//! Sign-up, sign-in, sign-out, and password hashing.

use std::{net::IpAddr, sync::LazyLock};

use argon2::{
    Argon2, PasswordHash, PasswordHasher, PasswordVerifier,
    password_hash::{SaltString, rand_core::OsRng},
};
use axum::{
    Extension, Json,
    extract::State,
    http::{HeaderMap, StatusCode, header},
    response::{IntoResponse, Response},
};
use serde::Deserialize;
use serde_json::json;
use sqlx::PgPool;
use uuid::Uuid;

use crate::{
    App,
    interview::{ApiError, bad},
    security::ClientIp,
    sessions::{self, Account},
};

type ApiResult<T> = Result<T, ApiError>;

const WRONG_CREDENTIALS: &str = "Username or password is incorrect.";

/// Verified against when a username does not exist, so a failed sign-in takes
/// the same time whether or not the account is real.
static TIMING_GUARD: LazyLock<String> = LazyLock::new(|| {
    Argon2::default()
        .hash_password(b"pairprep-timing-guard", &SaltString::generate(&mut OsRng))
        .expect("argon2 hashes a static password")
        .to_string()
});

pub(crate) async fn account(headers: &HeaderMap, db: &PgPool) -> ApiResult<Option<Account>> {
    Ok(sessions::current(headers, db)
        .await?
        .map(|session| session.account))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Credentials {
    username: String,
    password: String,
    pilot_code: Option<String>,
}

pub async fn signup(
    State(app): State<App>,
    Extension(ClientIp(ip)): Extension<ClientIp>,
    headers: HeaderMap,
    Json(input): Json<Credentials>,
) -> ApiResult<Response> {
    authorize(app, ip, headers, input, true).await
}

pub async fn login(
    State(app): State<App>,
    Extension(ClientIp(ip)): Extension<ClientIp>,
    headers: HeaderMap,
    Json(input): Json<Credentials>,
) -> ApiResult<Response> {
    authorize(app, ip, headers, input, false).await
}

async fn authorize(
    app: App,
    ip: IpAddr,
    headers: HeaderMap,
    input: Credentials,
    signup: bool,
) -> ApiResult<Response> {
    if signup {
        app.limits.signup_ip.check(&ip)?;
    } else {
        app.limits.login_ip.check(&ip)?;
    }
    if signup
        && app
            .pilot
            .as_ref()
            .is_some_and(|pilot| !pilot.allows_signup(input.pilot_code.as_deref()))
    {
        return Err(ApiError::new(
            StatusCode::FORBIDDEN,
            "Enter the signup code provided by the pilot organizer.",
        ));
    }
    let _permit = app
        .pilot
        .as_ref()
        .map(|pilot| pilot.auth_permit())
        .transpose()?;
    let username = valid_username(&input.username)?;
    let password = valid_password(input.password)?;

    let account: Account = if signup {
        if let Some(hosted) = &app.pilot {
            hosted.admit_signup().await?;
        }
        let hash = hash_password(password).await?;
        sqlx::query_as(
            "INSERT INTO accounts (id, username, password_hash) VALUES ($1, $2, $3)
             ON CONFLICT (username) DO NOTHING RETURNING id, username, created_at",
        )
        .bind(Uuid::new_v4().to_string())
        .bind(&username)
        .bind(hash)
        .fetch_optional(&app.db)
        .await?
        .ok_or(ApiError::new(
            StatusCode::CONFLICT,
            "That username is already taken.",
        ))?
    } else {
        // Counted for every name, real or not, so the limit reveals nothing.
        app.limits.login_user.check(&username)?;
        let found: Option<(String, String, i64)> = sqlx::query_as(
            "SELECT id, password_hash, created_at FROM accounts WHERE username = $1",
        )
        .bind(&username)
        .fetch_optional(&app.db)
        .await?;
        let stored = found.as_ref().map(|(_, hash, _)| hash.clone());
        let valid = verify_password(password, stored).await;
        match found {
            Some((id, _, created_at)) if valid => Account {
                id,
                username: username.clone(),
                created_at,
            },
            _ => return Err(bad(WRONG_CREDENTIALS)),
        }
    };

    // Replace any session this browser already had, so a token planted before
    // sign-in can never become an authenticated session.
    sessions::end_current(&app.db, &headers).await?;
    let token = sessions::start(&app.db, &account.id, &headers).await?;
    let mut response = Json(json!(account)).into_response();
    response.headers_mut().insert(
        header::SET_COOKIE,
        sessions::set_cookie(&token, app.pilot.is_some()),
    );
    Ok(response)
}

pub async fn me(State(app): State<App>, headers: HeaderMap) -> ApiResult<Json<serde_json::Value>> {
    Ok(Json(json!({
        "account": account(&headers, &app.db).await?,
        "pilotSignup": app.pilot.as_ref().is_some_and(|pilot| pilot.signup_restricted()),
    })))
}

pub async fn logout(State(app): State<App>, headers: HeaderMap) -> ApiResult<Response> {
    sessions::end_current(&app.db, &headers).await?;
    Ok((
        [(
            header::SET_COOKIE,
            sessions::clear_cookie(app.pilot.is_some()),
        )],
        StatusCode::NO_CONTENT,
    )
        .into_response())
}

pub(crate) fn valid_username(raw: &str) -> ApiResult<String> {
    let username = raw.trim().to_ascii_lowercase();
    if !(3..=30).contains(&username.len())
        || !username
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-')
    {
        return Err(bad(
            "Use a username with 3–30 letters, numbers, hyphens, or underscores.",
        ));
    }
    Ok(username)
}

/// Bounded above so a huge password cannot make hashing expensive.
pub(crate) fn valid_password(password: String) -> ApiResult<String> {
    if !(8..=128).contains(&password.len()) {
        return Err(bad("Use a password between 8 and 128 characters."));
    }
    Ok(password)
}

pub(crate) async fn hash_password(password: String) -> ApiResult<String> {
    tokio::task::spawn_blocking(move || {
        Argon2::default()
            .hash_password(password.as_bytes(), &SaltString::generate(&mut OsRng))
            .map(|value| value.to_string())
    })
    .await
    .ok()
    .and_then(Result::ok)
    .ok_or(bad("Could not save the password."))
}

/// Check a password against a stored hash. With no stored hash, check against
/// a decoy and fail, taking the same time as a real check.
pub(crate) async fn verify_password(password: String, stored: Option<String>) -> bool {
    let known = stored.is_some();
    let hash = stored.unwrap_or_else(|| TIMING_GUARD.clone());
    let matches = tokio::task::spawn_blocking(move || {
        PasswordHash::new(&hash).is_ok_and(|hash| {
            Argon2::default()
                .verify_password(password.as_bytes(), &hash)
                .is_ok()
        })
    })
    .await
    .unwrap_or(false);
    known && matches
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_and_validates_usernames() {
        assert_eq!(
            valid_username("  Riley_99 ").ok().as_deref(),
            Some("riley_99")
        );
        assert!(valid_username("ab").is_err());
        assert!(valid_username("robert'); drop table").is_err());
        assert!(valid_username(&"a".repeat(31)).is_err());
    }

    #[test]
    fn bounds_password_length() {
        assert!(valid_password("short".into()).is_err());
        assert!(valid_password("long enough".into()).is_ok());
        assert!(valid_password("x".repeat(129)).is_err());
    }

    #[tokio::test]
    async fn verifies_real_hashes_and_rejects_missing_accounts() {
        let hash = hash_password("correct horse".into()).await.ok().unwrap();
        assert!(verify_password("correct horse".into(), Some(hash.clone())).await);
        assert!(!verify_password("wrong horse".into(), Some(hash)).await);
        assert!(!verify_password("pairprep-timing-guard".into(), None).await);
    }
}

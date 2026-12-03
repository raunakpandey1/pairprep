//! The signed-in account's profile, password, and active sessions.

use axum::{
    Json,
    extract::State,
    http::{HeaderMap, StatusCode, header},
    response::{IntoResponse, Response},
};
use serde::{Deserialize, Serialize};
use serde_json::json;
use sqlx::FromRow;

use crate::{
    App,
    accounts::{hash_password, valid_password, verify_password},
    interview::{ApiError, bad},
    sessions::{self, Session},
};

type ApiResult<T> = Result<T, ApiError>;

async fn signed_in(app: &App, headers: &HeaderMap) -> ApiResult<Session> {
    sessions::current(headers, &app.db)
        .await?
        .ok_or(ApiError::new(
            StatusCode::UNAUTHORIZED,
            "Sign in to continue.",
        ))
}

#[derive(FromRow, Serialize)]
#[serde(rename_all = "camelCase")]
struct Stats {
    as_interviewer: i64,
    as_candidate: i64,
    practice_attempts: i64,
}

pub async fn profile(
    State(app): State<App>,
    headers: HeaderMap,
) -> ApiResult<Json<serde_json::Value>> {
    let session = signed_in(&app, &headers).await?;
    let stats: Stats = sqlx::query_as(
        "SELECT
            count(*) FILTER (WHERE host_id = $1 AND retry_of IS NULL) AS as_interviewer,
            count(*) FILTER (WHERE guest_id = $1) AS as_candidate,
            count(*) FILTER (WHERE host_id = $1 AND retry_of IS NOT NULL) AS practice_attempts
         FROM interviews WHERE host_id = $1 OR guest_id = $1",
    )
    .bind(&session.account.id)
    .fetch_one(&app.db)
    .await?;
    Ok(Json(json!({ "account": session.account, "stats": stats })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PasswordChange {
    current_password: String,
    new_password: String,
}

/// Change the password, sign out every other session, and issue a fresh
/// cookie for this one.
pub async fn change_password(
    State(app): State<App>,
    headers: HeaderMap,
    Json(input): Json<PasswordChange>,
) -> ApiResult<Response> {
    let session = signed_in(&app, &headers).await?;
    app.limits.account.check(&session.account.id)?;
    let new_password = valid_password(input.new_password)?;
    if new_password == input.current_password {
        return Err(bad("Choose a password different from the current one."));
    }
    let stored: String = sqlx::query_scalar("SELECT password_hash FROM accounts WHERE id = $1")
        .bind(&session.account.id)
        .fetch_one(&app.db)
        .await?;
    if !verify_password(input.current_password, Some(stored)).await {
        return Err(bad("The current password is incorrect."));
    }
    let hash = hash_password(new_password).await?;
    let mut txn = app.db.begin().await?;
    sqlx::query("UPDATE accounts SET password_hash = $2 WHERE id = $1")
        .bind(&session.account.id)
        .bind(hash)
        .execute(&mut *txn)
        .await?;
    sqlx::query("DELETE FROM account_sessions WHERE account_id = $1")
        .bind(&session.account.id)
        .execute(&mut *txn)
        .await?;
    let token = sessions::start(&mut *txn, &session.account.id, &headers).await?;
    txn.commit().await?;
    Ok((
        [(
            header::SET_COOKIE,
            sessions::set_cookie(&token, app.pilot.is_some()),
        )],
        StatusCode::NO_CONTENT,
    )
        .into_response())
}

pub async fn list_sessions(
    State(app): State<App>,
    headers: HeaderMap,
) -> ApiResult<Json<serde_json::Value>> {
    let session = signed_in(&app, &headers).await?;
    Ok(Json(
        json!({ "sessions": sessions::list(&app.db, &session).await? }),
    ))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Revoke {
    id: Option<String>,
    #[serde(default)]
    others: bool,
}

/// Sign out one session by its ID, or every session except this one.
pub async fn revoke_sessions(
    State(app): State<App>,
    headers: HeaderMap,
    Json(input): Json<Revoke>,
) -> ApiResult<Response> {
    let session = signed_in(&app, &headers).await?;
    app.limits.account.check(&session.account.id)?;
    let ended_current = match (input.others, input.id) {
        (true, None) => {
            sqlx::query("DELETE FROM account_sessions WHERE account_id = $1 AND id <> $2")
                .bind(&session.account.id)
                .bind(&session.id)
                .execute(&app.db)
                .await?;
            false
        }
        (false, Some(id)) if id.len() <= 64 => {
            // Scoped to the caller's account: another account's session ID
            // matches nothing.
            sqlx::query("DELETE FROM account_sessions WHERE account_id = $1 AND id = $2")
                .bind(&session.account.id)
                .bind(&id)
                .execute(&app.db)
                .await?;
            id == session.id
        }
        _ => return Err(bad("Choose a session to sign out.")),
    };
    let mut response = StatusCode::NO_CONTENT.into_response();
    if ended_current {
        response.headers_mut().insert(
            header::SET_COOKIE,
            sessions::clear_cookie(app.pilot.is_some()),
        );
    }
    Ok(response)
}

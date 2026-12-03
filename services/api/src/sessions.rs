//! Account sessions.
//!
//! The browser holds a random 256-bit token in an HttpOnly, SameSite=Strict
//! cookie. The database stores only its SHA-256 hash, so a copy of the
//! database cannot be replayed as a login. A session ends 7 days after sign-in
//! or after 3 days without use, whichever comes first.

use axum::http::{HeaderMap, HeaderValue, header};
use serde::Serialize;
use sha2::{Digest, Sha256};
use sqlx::{FromRow, PgExecutor, PgPool};
use uuid::Uuid;

use crate::interview::{ApiError, now, token};

pub const MAX_AGE: i64 = 7 * 24 * 60 * 60;
pub const IDLE: i64 = 3 * 24 * 60 * 60;
/// Avoid a database write on every request: refresh `last_seen_at` at most
/// this often.
const TOUCH: i64 = 5 * 60;
const COOKIE: &str = "pairprep_session";

#[derive(FromRow, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    #[serde(skip)]
    pub(crate) id: String,
    pub(crate) username: String,
    pub(crate) created_at: i64,
}

pub struct Session {
    pub(crate) id: String,
    pub(crate) account: Account,
}

#[derive(FromRow)]
struct SessionRow {
    session_id: String,
    last_seen_at: i64,
    id: String,
    username: String,
    created_at: i64,
}

#[derive(FromRow, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Device {
    pub(crate) id: String,
    device: String,
    created_at: i64,
    last_seen_at: i64,
    #[sqlx(skip)]
    current: bool,
}

pub fn hash(token: &str) -> String {
    format!("{:x}", Sha256::digest(token.as_bytes()))
}

/// The session token from the request cookie, if it has the expected shape.
pub fn cookie_token(headers: &HeaderMap) -> Option<&str> {
    headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|value| value.to_str().ok())
        .flat_map(|value| value.split(';'))
        .find_map(|part| part.trim().strip_prefix("pairprep_session="))
        .filter(|value| value.len() == 64 && value.bytes().all(|c| c.is_ascii_hexdigit()))
}

/// Resolve the signed-in account, refreshing the idle timer when it is due.
pub async fn current(headers: &HeaderMap, db: &PgPool) -> Result<Option<Session>, ApiError> {
    let Some(token) = cookie_token(headers) else {
        return Ok(None);
    };
    let at = now();
    let row: Option<SessionRow> = sqlx::query_as(
        "SELECT s.id AS session_id, s.last_seen_at, a.id, a.username, a.created_at
         FROM account_sessions s JOIN accounts a ON a.id = s.account_id
         WHERE s.token_hash = $1 AND s.expires_at > $2 AND s.last_seen_at > $3",
    )
    .bind(hash(token))
    .bind(at)
    .bind(at - IDLE)
    .fetch_optional(db)
    .await?;
    let Some(row) = row else { return Ok(None) };
    if row.last_seen_at <= at - TOUCH {
        sqlx::query("UPDATE account_sessions SET last_seen_at = $2 WHERE id = $1")
            .bind(&row.session_id)
            .bind(at)
            .execute(db)
            .await?;
    }
    Ok(Some(Session {
        id: row.session_id,
        account: Account {
            id: row.id,
            username: row.username,
            created_at: row.created_at,
        },
    }))
}

/// Create a session and return the token to place in the cookie.
pub async fn start(
    db: impl PgExecutor<'_>,
    account_id: &str,
    headers: &HeaderMap,
) -> Result<String, ApiError> {
    let token = token();
    let at = now();
    sqlx::query(
        "INSERT INTO account_sessions (id, token_hash, account_id, created_at, last_seen_at, expires_at, device)
         VALUES ($1, $2, $3, $4, $4, $5, $6)",
    )
    .bind(Uuid::new_v4().to_string())
    .bind(hash(&token))
    .bind(account_id)
    .bind(at)
    .bind(at + MAX_AGE)
    .bind(device_label(headers))
    .execute(db)
    .await?;
    Ok(token)
}

/// End the session named by the request cookie, if any.
pub async fn end_current(db: &PgPool, headers: &HeaderMap) -> Result<(), ApiError> {
    if let Some(token) = cookie_token(headers) {
        sqlx::query("DELETE FROM account_sessions WHERE token_hash = $1")
            .bind(hash(token))
            .execute(db)
            .await?;
    }
    Ok(())
}

pub async fn list(db: &PgPool, session: &Session) -> Result<Vec<Device>, ApiError> {
    let mut devices: Vec<Device> = sqlx::query_as(
        "SELECT id, device, created_at, last_seen_at FROM account_sessions
         WHERE account_id = $1 AND expires_at > $2 AND last_seen_at > $3
         ORDER BY last_seen_at DESC",
    )
    .bind(&session.account.id)
    .bind(now())
    .bind(now() - IDLE)
    .fetch_all(db)
    .await?;
    for device in &mut devices {
        device.current = device.id == session.id;
    }
    Ok(devices)
}

pub async fn cleanup(db: &PgPool) -> Result<u64, sqlx::Error> {
    Ok(
        sqlx::query("DELETE FROM account_sessions WHERE expires_at <= $1 OR last_seen_at <= $2")
            .bind(now())
            .bind(now() - IDLE)
            .execute(db)
            .await?
            .rows_affected(),
    )
}

pub fn set_cookie(token: &str, secure: bool) -> HeaderValue {
    HeaderValue::from_str(&format!(
        "{COOKIE}={token}; Path=/; HttpOnly; SameSite=Strict; Max-Age={MAX_AGE}{}",
        if secure { "; Secure" } else { "" }
    ))
    .expect("session cookie uses generated hexadecimal")
}

pub fn clear_cookie(secure: bool) -> HeaderValue {
    HeaderValue::from_static(if secure {
        "pairprep_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0; Secure"
    } else {
        "pairprep_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0"
    })
}

/// A coarse "Browser on OS" label so people can recognize their devices.
/// The full user agent and the IP address are never stored.
pub fn device_label(headers: &HeaderMap) -> String {
    let agent = headers
        .get(header::USER_AGENT)
        .and_then(|value| value.to_str().ok())
        .unwrap_or_default();
    let browser = [
        ("Edg/", "Edge"),
        ("OPR/", "Opera"),
        ("Firefox/", "Firefox"),
        ("Chrome/", "Chrome"),
        ("Safari/", "Safari"),
    ]
    .into_iter()
    .find(|(needle, _)| agent.contains(needle))
    .map_or("Browser", |(_, name)| name);
    let system = [
        ("iPhone", "iOS"),
        ("iPad", "iPadOS"),
        ("Android", "Android"),
        ("Windows", "Windows"),
        ("Mac OS X", "macOS"),
        ("CrOS", "ChromeOS"),
        ("Linux", "Linux"),
    ]
    .into_iter()
    .find(|(needle, _)| agent.contains(needle))
    .map_or("unknown device", |(_, name)| name);
    format!("{browser} on {system}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stores_a_one_way_hash_of_the_token() {
        let token = "a".repeat(64);
        let stored = hash(&token);
        assert_eq!(stored.len(), 64);
        assert_ne!(stored, token);
        assert_eq!(stored, hash(&token));
    }

    #[test]
    fn reads_only_well_formed_session_cookies() {
        let mut headers = HeaderMap::new();
        let token = "0123456789abcdef".repeat(4);
        headers.insert(
            header::COOKIE,
            HeaderValue::from_str(&format!("theme=dark; pairprep_session={token}")).unwrap(),
        );
        assert_eq!(cookie_token(&headers), Some(token.as_str()));
        headers.insert(
            header::COOKIE,
            HeaderValue::from_static("pairprep_session=' OR 1=1 --"),
        );
        assert_eq!(cookie_token(&headers), None);
    }

    #[test]
    fn labels_devices_without_keeping_the_user_agent() {
        let mut headers = HeaderMap::new();
        headers.insert(
            header::USER_AGENT,
            HeaderValue::from_static(
                "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
            ),
        );
        assert_eq!(device_label(&headers), "Chrome on macOS");
        assert_eq!(device_label(&HeaderMap::new()), "Browser on unknown device");
    }

    #[test]
    fn cookies_are_http_only_and_strict() {
        let cookie = set_cookie(&"f".repeat(64), true);
        let value = cookie.to_str().unwrap();
        assert!(value.contains("HttpOnly"));
        assert!(value.contains("SameSite=Strict"));
        assert!(value.ends_with("; Secure"));
        assert!(
            !set_cookie(&"f".repeat(64), false)
                .to_str()
                .unwrap()
                .contains("Secure")
        );
    }
}

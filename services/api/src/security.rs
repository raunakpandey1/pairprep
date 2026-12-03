//! Request admission: trusted client identity, the global per-IP limit, and
//! access logging.
//!
//! In hosted mode the browser reaches REST routes only through the Next.js
//! proxy, which adds a shared secret and the visitor's IP address. Requests
//! without the secret are refused, so nobody can bypass per-IP limits by
//! calling the API origin directly. The health check and the WebSocket
//! endpoint stay reachable directly: the socket is authorized by a one-use
//! ticket that was itself issued through the proxy.

use std::{
    net::{IpAddr, SocketAddr},
    time::Instant,
};

use anyhow::{Result, ensure};
use axum::{
    Json,
    extract::{ConnectInfo, Request, State},
    http::{HeaderMap, StatusCode, header},
    middleware::Next,
    response::{IntoResponse, Response},
};
use serde_json::json;
use subtle::ConstantTimeEq;

use crate::App;

pub const PROXY_TOKEN: &str = "x-pairprep-proxy-token";
pub const CLIENT_IP: &str = "x-pairprep-client-ip";

/// The visitor's address as far as the API can trust it.
#[derive(Clone, Copy, Debug)]
pub struct ClientIp(pub IpAddr);

/// Read `PAIRPREP_PROXY_SECRET`. It is required in hosted mode.
pub fn proxy_secret_from_env(hosted: bool) -> Result<Option<String>> {
    let secret = std::env::var("PAIRPREP_PROXY_SECRET")
        .ok()
        .filter(|value| !value.is_empty());
    ensure!(
        secret.is_some() || !hosted,
        "set PAIRPREP_PROXY_SECRET to the same value on the API and the frontend"
    );
    if let Some(secret) = &secret {
        ensure!(
            (32..=128).contains(&secret.len()) && secret.bytes().all(|c| c.is_ascii_alphanumeric()),
            "PAIRPREP_PROXY_SECRET must contain 32–128 ASCII letters and numbers"
        );
    }
    Ok(secret)
}

/// Routes the browser may call without going through the proxy.
fn direct_route(path: &str) -> bool {
    path == "/health" || (path.starts_with("/rooms/") && path.ends_with("/sync"))
}

fn proxied(secret: Option<&str>, headers: &HeaderMap) -> bool {
    let (Some(secret), Some(given)) = (secret, headers.get(PROXY_TOKEN)) else {
        return false;
    };
    secret.as_bytes().ct_eq(given.as_bytes()).into()
}

pub async fn middleware(
    State(app): State<App>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    mut request: Request,
    next: Next,
) -> Response {
    let started = Instant::now();
    let method = request.method().clone();
    let path = request.uri().path().to_owned();
    let direct = direct_route(&path);
    let trusted = proxied(app.proxy_secret.as_deref(), request.headers());
    if app.pilot.is_some() && !trusted && !direct {
        return StatusCode::FORBIDDEN.into_response();
    }
    let forwarded = trusted
        .then(|| request.headers().get(CLIENT_IP))
        .flatten()
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.trim().parse::<IpAddr>().ok());
    let ip = forwarded.unwrap_or_else(|| peer.ip());
    // Never pass the proxy credentials further into the application.
    request.headers_mut().remove(PROXY_TOKEN);
    request.headers_mut().remove(CLIENT_IP);

    // A direct socket connection on the hosted API arrives from the hosting
    // provider's proxy address, shared by every visitor, so it is limited
    // per connection instead of per address.
    if (!direct || trusted || app.pilot.is_none())
        && let Err(limited) = app.limits.any.check(&ip)
    {
        return limited.into_response();
    }
    request.extensions_mut().insert(ClientIp(ip));
    let response = generic_rejection(next.run(request).await);
    if path != "/health" {
        // Log only the method, path, status, and timing. Queries can carry room
        // tickets, and headers carry cookies, so neither is logged.
        eprintln!(
            "{method} {path} {} {}ms",
            response.status().as_u16(),
            started.elapsed().as_millis()
        );
    }
    response
}

/// Axum's extractor rejections (malformed JSON, a bad path or query) answer
/// in plain text that names internal fields. Replace them with the same JSON
/// shape every other error uses.
fn generic_rejection(response: Response) -> Response {
    let plain_text = response
        .headers()
        .get(header::CONTENT_TYPE)
        .is_some_and(|value| value.as_bytes().starts_with(b"text/plain"));
    let status = response.status();
    if plain_text && status.is_client_error() {
        return (
            status,
            Json(json!({ "error": "The request could not be read." })),
        )
            .into_response();
    }
    response
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::HeaderValue;

    #[test]
    fn hides_extractor_details() {
        let leaked = (
            StatusCode::UNPROCESSABLE_ENTITY,
            "Failed to deserialize the JSON body: unknown variant `language`",
        )
            .into_response();
        let replaced = generic_rejection(leaked);
        assert_eq!(replaced.status(), StatusCode::UNPROCESSABLE_ENTITY);
        assert_eq!(replaced.headers()[header::CONTENT_TYPE], "application/json");
        let fine = generic_rejection(StatusCode::NO_CONTENT.into_response());
        assert_eq!(fine.status(), StatusCode::NO_CONTENT);
    }

    #[test]
    fn only_health_and_sockets_skip_the_proxy() {
        assert!(direct_route("/health"));
        assert!(direct_route("/rooms/abc/sync"));
        assert!(!direct_route("/login"));
        assert!(!direct_route("/rooms/abc/control"));
        assert!(!direct_route("/sync"));
    }

    #[test]
    fn trusts_only_the_matching_proxy_token() {
        let secret = "a".repeat(40);
        let mut headers = HeaderMap::new();
        assert!(!proxied(Some(&secret), &headers));
        headers.insert(PROXY_TOKEN, HeaderValue::from_static("wrong"));
        assert!(!proxied(Some(&secret), &headers));
        headers.insert(PROXY_TOKEN, HeaderValue::from_str(&secret).unwrap());
        assert!(proxied(Some(&secret), &headers));
        assert!(!proxied(None, &headers));
    }
}

use std::{
    collections::{HashMap, VecDeque},
    sync::Arc,
    time::{Duration, Instant},
};

use anyhow::{Context, Result, ensure};
use axum::{
    Extension, Json,
    extract::{Path, Query, Request, State},
    http::{HeaderMap, HeaderValue, Method, StatusCode, Uri, header},
    middleware::Next,
    response::{IntoResponse, Response},
};
use serde_json::json;
use subtle::ConstantTimeEq;
use tokio::sync::{Mutex, Semaphore};

use crate::{
    App, Participant, Ticket,
    interview::{ApiError, forbidden, room, token},
    security::ClientIp,
};

const SOCKET_TTL: Duration = Duration::from_secs(30);
const MAX_PENDING_TICKETS: usize = 512;

struct SocketTicket {
    room_id: String,
    role: Participant,
    expires: Instant,
}

pub struct Pilot {
    origin: HeaderValue,
    signup_code: Option<String>,
    tickets: Mutex<HashMap<String, SocketTicket>>,
    auth_slots: Arc<Semaphore>,
    signups: Mutex<VecDeque<Instant>>,
    room_creations: Mutex<VecDeque<Instant>>,
}

impl Pilot {
    pub fn from_env() -> Result<Option<Self>> {
        let mode = std::env::var("APP_ENV").context("set APP_ENV to dev, pilot, or production")?;
        if mode == "dev" {
            return Ok(None);
        }
        ensure!(
            matches!(mode.as_str(), "pilot" | "production"),
            "set APP_ENV to dev, pilot, or production"
        );
        let raw =
            std::env::var("PAIRPREP_PUBLIC_ORIGIN").context("set the exact HTTPS pilot origin")?;
        let uri: Uri = raw.parse().context("invalid pilot origin")?;
        ensure!(
            uri.scheme_str() == Some("https")
                && uri.host().is_some()
                && !raw.contains('@')
                && raw.strip_prefix("https://")
                    == uri.authority().map(|authority| authority.as_str()),
            "pilot origin must be an HTTPS origin without a path"
        );
        let signup_code = if mode == "pilot" {
            let code =
                std::env::var("PAIRPREP_PILOT_SIGNUP_CODE").context("set a pilot signup code")?;
            ensure!(
                (24..=128).contains(&code.len()) && code.bytes().all(|c| c.is_ascii_alphanumeric()),
                "pilot signup code must contain 24–128 ASCII letters and numbers"
            );
            Some(code)
        } else {
            None
        };
        Ok(Some(Self {
            origin: HeaderValue::from_str(&raw)?,
            signup_code,
            tickets: Mutex::default(),
            auth_slots: Arc::new(Semaphore::new(2)),
            signups: Mutex::default(),
            room_creations: Mutex::default(),
        }))
    }

    pub fn has_origin(&self, headers: &HeaderMap) -> bool {
        headers.get(header::ORIGIN) == Some(&self.origin)
    }

    pub fn allows_signup(&self, provided: Option<&str>) -> bool {
        self.signup_code.as_ref().is_none_or(|code| {
            code.as_bytes()
                .ct_eq(provided.unwrap_or_default().as_bytes())
                .into()
        })
    }

    pub fn signup_restricted(&self) -> bool {
        self.signup_code.is_some()
    }

    pub async fn admit_signup(&self) -> Result<(), ApiError> {
        admit(
            &self.signups,
            30,
            "Too many new accounts. Try again in a minute.",
        )
        .await
    }

    pub async fn admit_room_creation(&self) -> Result<(), ApiError> {
        admit(
            &self.room_creations,
            60,
            "Too many new rooms. Try again in a minute.",
        )
        .await
    }

    pub fn auth_permit(&self) -> Result<tokio::sync::OwnedSemaphorePermit, ApiError> {
        self.auth_slots.clone().try_acquire_owned().map_err(|_| {
            ApiError::new(
                StatusCode::TOO_MANY_REQUESTS,
                "Sign-in is busy. Try again shortly.",
            )
        })
    }

    pub async fn redeem(&self, token: &str, room: &str) -> Option<Participant> {
        let mut tickets = self.tickets.lock().await;
        let valid = tickets
            .get(token)
            .is_some_and(|ticket| ticket.room_id == room && ticket.expires > Instant::now());
        valid.then(|| tickets.remove(token).expect("ticket was checked").role)
    }
}

async fn admit(
    events: &Mutex<VecDeque<Instant>>,
    limit: usize,
    message: &'static str,
) -> Result<(), ApiError> {
    let mut events = events.lock().await;
    let now = Instant::now();
    while events
        .front()
        .is_some_and(|at| now.duration_since(*at) >= Duration::from_secs(60))
    {
        events.pop_front();
    }
    if events.len() >= limit {
        return Err(ApiError::new(StatusCode::TOO_MANY_REQUESTS, message));
    }
    events.push_back(now);
    Ok(())
}

pub async fn middleware(State(app): State<App>, mut request: Request, next: Next) -> Response {
    let mut query = request.uri().query().unwrap_or_default().to_string();
    let has_query_ticket =
        url::form_urlencoded::parse(query.as_bytes()).any(|(key, _)| key == "ticket");
    if let Some(pilot) = &app.pilot
        && (has_query_ticket
            || (request.method() != Method::GET
                && request.method() != Method::HEAD
                && !pilot.has_origin(request.headers())))
    {
        return StatusCode::FORBIDDEN.into_response();
    }
    if let Some(value) = request.headers_mut().remove("x-pairprep-room-ticket") {
        let Ok(ticket) = value.to_str() else {
            return StatusCode::BAD_REQUEST.into_response();
        };
        if has_query_ticket || ticket.len() != 64 || !ticket.bytes().all(|c| c.is_ascii_hexdigit())
        {
            return StatusCode::BAD_REQUEST.into_response();
        }
        if !query.is_empty() {
            query.push('&');
        }
        query.push_str("ticket=");
        query.push_str(ticket);
        let mut uri = request.uri().clone().into_parts();
        uri.path_and_query = format!("{}?{query}", request.uri().path()).parse().ok();
        let Ok(uri) = Uri::from_parts(uri) else {
            return StatusCode::BAD_REQUEST.into_response();
        };
        *request.uri_mut() = uri;
    }
    let mut response = next.run(request).await;
    if app.pilot.is_some() {
        response
            .headers_mut()
            .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    }
    response
}

pub async fn issue(
    State(app): State<App>,
    Extension(ClientIp(ip)): Extension<ClientIp>,
    Path(id): Path<String>,
    Query(query): Query<Ticket>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let pilot = app.pilot.as_ref().ok_or_else(forbidden)?;
    app.limits.socket.check(&ip)?;
    let found = room(&app, &id).await?;
    let state = found.state.lock().await;
    let data = state.interview.as_ref().ok_or_else(forbidden)?;
    let role = data.role(&query.ticket).ok_or_else(forbidden)?;
    if data.purged || data.expired(app.grace) || data.guest_expired(role, app.grace) {
        return Err(forbidden());
    }
    drop(state);
    let key = token();
    let mut tickets = pilot.tickets.lock().await;
    let now = Instant::now();
    tickets.retain(|_, ticket| ticket.expires > now);
    if tickets.len() >= MAX_PENDING_TICKETS {
        return Err(ApiError::new(
            StatusCode::TOO_MANY_REQUESTS,
            "Too many connections. Try again shortly.",
        ));
    }
    tickets.insert(
        key.clone(),
        SocketTicket {
            room_id: id,
            role,
            expires: now + SOCKET_TTL,
        },
    );
    Ok(Json(json!({ "token": key })))
}

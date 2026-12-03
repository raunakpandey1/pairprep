use std::{
    collections::HashMap,
    sync::Arc,
    time::{Duration, Instant},
};

use anyhow::{Context, Result, ensure};
use axum::{
    Json,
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
    signup_code: String,
    tickets: Mutex<HashMap<String, SocketTicket>>,
    auth_slots: Arc<Semaphore>,
}

impl Pilot {
    pub fn from_env() -> Result<Option<Self>> {
        let mode = std::env::var("APP_ENV").context("set APP_ENV to dev or pilot")?;
        if mode == "dev" {
            return Ok(None);
        }
        ensure!(mode == "pilot", "set APP_ENV to dev or pilot");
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
        let signup_code =
            std::env::var("PAIRPREP_PILOT_SIGNUP_CODE").context("set a pilot signup code")?;
        ensure!(
            (24..=128).contains(&signup_code.len())
                && signup_code.bytes().all(|c| c.is_ascii_alphanumeric()),
            "pilot signup code must contain 24–128 ASCII letters and numbers"
        );
        Ok(Some(Self {
            origin: HeaderValue::from_str(&raw)?,
            signup_code,
            tickets: Mutex::default(),
            auth_slots: Arc::new(Semaphore::new(2)),
        }))
    }

    pub fn has_origin(&self, headers: &HeaderMap) -> bool {
        headers.get(header::ORIGIN) == Some(&self.origin)
    }

    pub fn allows_signup(&self, provided: Option<&str>) -> bool {
        self.signup_code
            .as_bytes()
            .ct_eq(provided.unwrap_or_default().as_bytes())
            .into()
    }

    pub fn auth_permit(&self) -> Result<tokio::sync::OwnedSemaphorePermit, ApiError> {
        self.auth_slots.clone().try_acquire_owned().map_err(|_| {
            ApiError(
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

pub async fn middleware(State(app): State<App>, mut request: Request, next: Next) -> Response {
    let mut query = request.uri().query().unwrap_or_default().to_string();
    let has_query_ticket =
        url::form_urlencoded::parse(query.as_bytes()).any(|(key, _)| key == "ticket");
    if let Some(pilot) = &app.pilot {
        if has_query_ticket
            || (request.method() != Method::GET
                && request.method() != Method::HEAD
                && !pilot.has_origin(request.headers()))
        {
            return StatusCode::FORBIDDEN.into_response();
        }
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
    Path(id): Path<String>,
    Query(query): Query<Ticket>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let pilot = app.pilot.as_ref().ok_or_else(forbidden)?;
    let found = room(&app, &id).await?;
    let state = found.state.lock().await;
    let data = state.interview.as_ref().ok_or_else(forbidden)?;
    let role = if data.host_ticket == query.ticket {
        Participant::Interviewer
    } else if data.guest_ticket.as_deref() == Some(&query.ticket) {
        Participant::Candidate
    } else {
        return Err(forbidden());
    };
    if data.purged || data.expired(app.grace) {
        return Err(forbidden());
    }
    drop(state);
    let key = token();
    let mut tickets = pilot.tickets.lock().await;
    let now = Instant::now();
    tickets.retain(|_, ticket| ticket.expires > now);
    if tickets.len() >= MAX_PENDING_TICKETS {
        return Err(ApiError(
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

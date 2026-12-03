use std::time::{SystemTime, UNIX_EPOCH};

use argon2::{
    Argon2, PasswordHash, PasswordHasher, PasswordVerifier,
    password_hash::{SaltString, rand_core::OsRng},
};
use axum::{
    Json,
    extract::{Path, Query, State},
    http::{HeaderMap, HeaderValue, StatusCode, header},
    response::{IntoResponse, Response},
};
use serde::{Deserialize, Serialize};
use serde_json::json;
use sqlx::{FromRow, PgPool};
use uuid::Uuid;
use yrs::{GetString, ReadTxn, StateVector, Text, Transact, Update};

use crate::{App, Participant, Room, Ticket, binary, load_doc, seed_snapshot, status};
use yrs::{
    sync::{Message, SyncMessage},
    updates::decoder::Decode,
};

pub const GRACE_SECONDS: i64 = 24 * 60 * 60;
const UNSAVED_ROOM_SECONDS: i64 = 24 * 60 * 60;
pub const LANGUAGES: [&str; 4] = ["plain", "cpp", "java", "python"];
type ApiResult<T> = Result<T, ApiError>;

pub fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .expect("system clock")
        .as_secs() as i64
}

pub struct ApiError(pub(crate) StatusCode, pub(crate) &'static str);

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (self.0, Json(json!({ "error": self.1 }))).into_response()
    }
}

impl From<sqlx::Error> for ApiError {
    fn from(error: sqlx::Error) -> Self {
        eprintln!("Interview storage error: {error}");
        Self(
            StatusCode::INTERNAL_SERVER_ERROR,
            "The room could not be saved.",
        )
    }
}

pub(crate) fn forbidden() -> ApiError {
    ApiError(
        StatusCode::FORBIDDEN,
        "You do not have access to this room.",
    )
}

pub(crate) fn bad(message: &'static str) -> ApiError {
    ApiError(StatusCode::BAD_REQUEST, message)
}

pub(crate) fn token() -> String {
    format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple())
}

#[derive(FromRow, Clone)]
pub struct Interview {
    pub id: String,
    pub(crate) host_id: Option<String>,
    host_retains: bool,
    pub host_ticket: String,
    pub(crate) guest_id: Option<String>,
    pub guest_ticket: Option<String>,
    guest_name: Option<String>,
    pub admitted: bool,
    pub coedit: bool,
    pub edit_epoch: i64,
    pub(crate) language: String,
    pub(crate) question_title: String,
    question_body: String,
    question_url: String,
    feedback: String,
    started_at: Option<i64>,
    pub ended_at: Option<i64>,
    pub(crate) purged: bool,
    pub(crate) opened_ms: i64,
    pub(crate) retry_of: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct RoomView<'a> {
    id: &'a str,
    retry_of: Option<&'a str>,
    guest_name: Option<&'a str>,
    admitted: bool,
    coedit: bool,
    language: &'a str,
    question_title: &'a str,
    question_body: &'a str,
    question_url: &'a str,
    started_at: Option<i64>,
    ended_at: Option<i64>,
}

impl Interview {
    fn view(&self) -> RoomView<'_> {
        RoomView {
            id: &self.id,
            retry_of: self.retry_of.as_deref(),
            guest_name: self.guest_name.as_deref(),
            admitted: self.admitted,
            coedit: self.coedit,
            language: &self.language,
            question_title: &self.question_title,
            question_body: &self.question_body,
            question_url: &self.question_url,
            started_at: self.started_at,
            ended_at: self.ended_at,
        }
    }

    pub fn live_frame(&self, participant: Participant) -> axum::extract::ws::Message {
        if participant == Participant::Candidate && !self.admitted {
            return status(json!({ "type": "waiting", "ended": self.ended_at.is_some() }));
        }
        status(json!({ "type": "room", "room": self.view() }))
    }

    pub fn can_view(&self, role: Participant) -> bool {
        !self.purged && self.ended_at.is_none() && (role != Participant::Candidate || self.admitted)
    }

    pub fn can_edit(&self, role: Participant) -> bool {
        self.can_view(role) && (role == Participant::Candidate || self.coedit)
    }

    fn retained(&self) -> bool {
        self.host_retains || self.guest_id.is_some() || self.retry_of.is_some()
    }

    pub(crate) fn expired(&self, grace: i64) -> bool {
        !self.retained() && self.ended_at.is_some_and(|end| end + grace <= now())
    }

    fn account_id(&self, role: Participant) -> Option<&str> {
        match role {
            Participant::Interviewer => self.host_id.as_deref(),
            Participant::Candidate => self.guest_id.as_deref(),
            Participant::Observer => None,
        }
    }

    fn guest_expiry(&self, role: Participant, grace: i64) -> Option<i64> {
        self.ended_at
            .filter(|_| self.account_id(role).is_none())
            .map(|end| end + grace)
    }

    pub(crate) fn guest_expired(&self, role: Participant, grace: i64) -> bool {
        self.guest_expiry(role, grace)
            .is_some_and(|end| end <= now())
    }

    pub(crate) fn role(&self, ticket: &str) -> Option<Participant> {
        if self.host_ticket == ticket {
            Some(Participant::Interviewer)
        } else if self.guest_ticket.as_deref() == Some(ticket) {
            Some(Participant::Candidate)
        } else {
            None
        }
    }
}

#[derive(FromRow, Serialize)]
pub struct Account {
    pub(crate) id: String,
    username: String,
}

pub(crate) async fn account(headers: &HeaderMap, db: &PgPool) -> ApiResult<Option<Account>> {
    let Some(cookie) = headers
        .get(header::COOKIE)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| {
            v.split(';')
                .find_map(|part| part.trim().strip_prefix("pairprep_session="))
        })
    else {
        return Ok(None);
    };
    Ok(sqlx::query_as("SELECT accounts.id, username FROM accounts JOIN account_sessions ON accounts.id = account_id WHERE token = $1 AND expires_at > $2")
        .bind(cookie).bind(now()).fetch_optional(db).await?)
}

#[derive(Deserialize)]
pub struct Credentials {
    username: String,
    password: String,
    #[serde(rename = "pilotCode")]
    pilot_code: Option<String>,
}

pub async fn signup(State(app): State<App>, Json(input): Json<Credentials>) -> ApiResult<Response> {
    authorize_account(app, input, true).await
}

pub async fn login(State(app): State<App>, Json(input): Json<Credentials>) -> ApiResult<Response> {
    authorize_account(app, input, false).await
}

async fn authorize_account(app: App, input: Credentials, signup: bool) -> ApiResult<Response> {
    if signup
        && app
            .pilot
            .as_ref()
            .is_some_and(|pilot| !pilot.allows_signup(input.pilot_code.as_deref()))
    {
        return Err(ApiError(
            StatusCode::FORBIDDEN,
            "Enter the signup code provided by the pilot organizer.",
        ));
    }
    let _permit = app
        .pilot
        .as_ref()
        .map(|pilot| pilot.auth_permit())
        .transpose()?;
    let username = input.username.trim().to_ascii_lowercase();
    let password = input.password;
    if !(3..=30).contains(&username.len())
        || !username
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-')
    {
        return Err(bad(
            "Use a username with 3–30 letters, numbers, hyphens, or underscores.",
        ));
    }
    if !(8..=128).contains(&password.len()) {
        return Err(bad("Use a password between 8 and 128 characters."));
    }
    let id = if signup {
        if let Some(hosted) = &app.pilot {
            hosted.admit_signup().await?;
        }
        let hash = tokio::task::spawn_blocking(move || {
            Argon2::default()
                .hash_password(password.as_bytes(), &SaltString::generate(&mut OsRng))
                .map(|value| value.to_string())
        })
        .await
        .map_err(|_| bad("Could not create the account."))?
        .map_err(|_| bad("Could not create the account."))?;
        let id = Uuid::new_v4().to_string();
        let count = sqlx::query("INSERT INTO accounts (id, username, password_hash) VALUES ($1, $2, $3) ON CONFLICT (username) DO NOTHING")
            .bind(&id).bind(&username).bind(hash).execute(&app.db).await?.rows_affected();
        if count == 0 {
            return Err(ApiError(
                StatusCode::CONFLICT,
                "That username is already taken.",
            ));
        }
        id
    } else {
        let Some((id, hash)): Option<(String, String)> =
            sqlx::query_as("SELECT id, password_hash FROM accounts WHERE username = $1")
                .bind(&username)
                .fetch_optional(&app.db)
                .await?
        else {
            return Err(bad("Username or password is incorrect."));
        };
        let valid = tokio::task::spawn_blocking(move || {
            PasswordHash::new(&hash).is_ok_and(|hash| {
                Argon2::default()
                    .verify_password(password.as_bytes(), &hash)
                    .is_ok()
            })
        })
        .await
        .unwrap_or(false);
        if !valid {
            return Err(bad("Username or password is incorrect."));
        }
        id
    };
    let session = token();
    sqlx::query("INSERT INTO account_sessions (token, account_id, expires_at) VALUES ($1, $2, $3)")
        .bind(&session)
        .bind(id)
        .bind(now() + 604800)
        .execute(&app.db)
        .await?;
    let mut response = Json(json!({ "username": username })).into_response();
    response.headers_mut().insert(
        header::SET_COOKIE,
        HeaderValue::from_str(&format!(
            "pairprep_session={session}; Path=/; HttpOnly; SameSite=Strict; Max-Age=604800{}",
            if app.pilot.is_some() { "; Secure" } else { "" }
        ))
        .expect("session cookie uses generated hexadecimal"),
    );
    Ok(response)
}

pub async fn me(State(app): State<App>, headers: HeaderMap) -> ApiResult<Json<serde_json::Value>> {
    Ok(Json(
        json!({ "account": account(&headers, &app.db).await?, "pilotSignup": app.pilot.as_ref().is_some_and(|pilot| pilot.signup_restricted()) }),
    ))
}

pub async fn logout(State(app): State<App>, headers: HeaderMap) -> ApiResult<Response> {
    if let Some(cookie) = headers.get(header::COOKIE).and_then(|v| v.to_str().ok()) {
        if let Some(token) = cookie
            .split(';')
            .find_map(|part| part.trim().strip_prefix("pairprep_session="))
        {
            sqlx::query("DELETE FROM account_sessions WHERE token = $1")
                .bind(token)
                .execute(&app.db)
                .await?;
        }
    }
    Ok((
        [(
            header::SET_COOKIE,
            if app.pilot.is_some() {
                "pairprep_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0; Secure"
            } else {
                "pairprep_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0"
            },
        )],
        StatusCode::NO_CONTENT,
    )
        .into_response())
}

pub async fn create(
    State(app): State<App>,
    headers: HeaderMap,
) -> ApiResult<Json<serde_json::Value>> {
    let user = account(&headers, &app.db).await?;
    if let Some(hosted) = &app.pilot {
        if user.is_none() && hosted.signup_restricted() {
            return Err(forbidden());
        }
        hosted.admit_room_creation().await?;
    }
    let id = Uuid::new_v4().to_string();
    let mut txn = app.db.begin().await?;
    let data: Interview = sqlx::query_as(
        "INSERT INTO interviews (id, host_id, host_ticket, host_retains)
         VALUES ($1, $2, $3, $2::text IS NOT NULL) RETURNING *",
    )
    .bind(&id)
    .bind(user.map(|user| user.id))
    .bind(token())
    .fetch_one(&mut *txn)
    .await?;
    seed_snapshot(&mut txn, &id, false).await?;
    txn.commit().await?;
    let doc = load_doc(&app.db, &id).await.map_err(|error| {
        eprintln!("Room load failed: {error:#}");
        ApiError(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not open the room.",
        )
    })?;
    let ticket = data.host_ticket.clone();
    app.rooms
        .write()
        .await
        .insert(id.clone(), Room::shared(doc, Some(data)));
    Ok(Json(
        json!({ "id": id, "ticket": ticket, "role": "interviewer" }),
    ))
}

#[derive(Deserialize)]
pub struct Guest {
    name: String,
}

pub async fn join(
    State(app): State<App>,
    Path(id): Path<String>,
    headers: HeaderMap,
    Json(guest): Json<Guest>,
) -> ApiResult<Json<serde_json::Value>> {
    let name = guest.name.trim();
    if name.is_empty() || name.chars().count() > 40 || name.chars().any(char::is_control) {
        return Err(bad("Enter a display name of up to 40 characters."));
    }
    let user = account(&headers, &app.db).await?;
    let room = room(&app, &id).await?;
    let mut current = room.state.lock().await;
    let data = current.interview.as_mut().ok_or_else(forbidden)?;
    if data.ended_at.is_some() || data.retry_of.is_some() {
        return Err(forbidden());
    }
    if data.guest_ticket.is_some() {
        return Err(ApiError(
            StatusCode::CONFLICT,
            "This room already has a candidate.",
        ));
    }
    *data = sqlx::query_as("UPDATE interviews SET guest_name = $2, guest_ticket = $3, guest_id = $4 WHERE id = $1 RETURNING *")
        .bind(id).bind(name).bind(token()).bind(user.map(|user| user.id)).fetch_one(&app.db).await?;
    room.notify_view_changed();
    Ok(Json(
        json!({ "ticket": data.guest_ticket, "role": "candidate" }),
    ))
}

pub async fn list(
    State(app): State<App>,
    headers: HeaderMap,
) -> ApiResult<Json<serde_json::Value>> {
    let user = account(&headers, &app.db).await?.ok_or_else(forbidden)?;
    let rows: Vec<Interview> = sqlx::query_as(
        "SELECT * FROM interviews WHERE host_id = $1 OR guest_id = $1 ORDER BY ended_at DESC NULLS FIRST, id",
    ).bind(&user.id).fetch_all(&app.db).await?;
    Ok(Json(json!({ "rooms": rows.iter().map(|data| json!({
        "id": data.id, "questionTitle": data.question_title, "endedAt": data.ended_at, "retryOf": data.retry_of,
        "role": if data.host_id.as_ref() == Some(&user.id) { "interviewer" } else { "candidate" },
    })).collect::<Vec<_>>() })))
}

#[derive(Deserialize)]
pub struct AccessQuery {
    ticket: Option<String>,
}

pub async fn access(
    State(app): State<App>,
    Path(id): Path<String>,
    Query(query): Query<AccessQuery>,
    headers: HeaderMap,
) -> ApiResult<Json<serde_json::Value>> {
    let user = if query.ticket.is_none() {
        account(&headers, &app.db).await?
    } else {
        None
    };
    let room = room(&app, &id).await?;
    let current = room.state.lock().await;
    let data = current.interview.as_ref().ok_or_else(forbidden)?;
    let role = match query.ticket.as_deref() {
        Some(ticket) => data.role(ticket),
        None => user.as_ref().and_then(|user| {
            [Participant::Interviewer, Participant::Candidate]
                .into_iter()
                .find(|role| data.account_id(*role) == Some(user.id.as_str()))
        }),
    }
    .ok_or_else(forbidden)?;
    if data.guest_expired(role, app.grace) {
        return Err(ApiError(
            StatusCode::GONE,
            "This guest session has expired.",
        ));
    }
    let ticket = if role == Participant::Interviewer {
        Some(data.host_ticket.as_str())
    } else {
        data.guest_ticket.as_deref()
    };
    let ended_at = if role == Participant::Interviewer || data.admitted {
        data.ended_at
    } else {
        None
    };
    Ok(Json(
        json!({ "ticket": ticket.ok_or_else(forbidden)?, "role": role.id(), "endedAt": ended_at }),
    ))
}

pub(crate) async fn room(app: &App, id: &str) -> ApiResult<std::sync::Arc<Room>> {
    app.rooms
        .read()
        .await
        .get(id)
        .cloned()
        .ok_or_else(forbidden)
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "camelCase")]
pub enum Control {
    Admit,
    Start,
    End,
    Language {
        language: String,
    },
    Coedit {
        enabled: bool,
    },
    Question {
        title: String,
        body: String,
        url: String,
    },
    Feedback {
        text: String,
    },
    InsertQuestion {
        title: String,
        body: String,
        url: String,
    },
}

pub async fn control(
    State(app): State<App>,
    Path(id): Path<String>,
    Query(query): Query<Ticket>,
    Json(control): Json<Control>,
) -> ApiResult<StatusCode> {
    let room = room(&app, &id).await?;
    let mut current = room.state.lock().await;
    let data = current.interview.as_mut().ok_or_else(forbidden)?;
    if query.ticket != data.host_ticket {
        return Err(forbidden());
    }
    if data.retry_of.is_some()
        && !matches!(
            control,
            Control::Language { .. } | Control::Start | Control::End
        )
    {
        return Err(forbidden());
    }
    let feedback = matches!(control, Control::Feedback { .. });
    if data.purged
        || data.expired(app.grace)
        || data.guest_expired(Participant::Interviewer, app.grace)
        || (feedback != data.ended_at.is_some())
    {
        return Err(bad(
            "That action is unavailable at this stage of the interview.",
        ));
    }
    if let Control::InsertQuestion { title, body, url } = control {
        if title.trim().is_empty()
            || title.chars().count() > 120
            || body.len() > 10_000
            || url.len() > 1_000
            || (!url.is_empty() && !url.starts_with("https://"))
        {
            return Err(bad("That question could not be inserted."));
        }
        let language = data.language.clone();
        let block = format_question(&language, [&title, &body, &url]);
        let next = yrs::Doc::new();
        let snapshot = current
            .doc
            .transact()
            .encode_state_as_update_v1(&StateVector::default());
        let snapshot =
            Update::decode_v1(&snapshot).map_err(|_| bad("Could not read the draft."))?;
        next.transact_mut()
            .apply_update(snapshot)
            .map_err(|_| bad("Could not read the draft."))?;
        let update = {
            let text = next.get_or_insert_text(format!("code:{language}"));
            let mut edit = next.transact_mut();
            text.insert(&mut edit, 0, &format!("{block}\n\n"));
            edit.encode_update_v1()
        };
        sqlx::query("INSERT INTO doc_updates (room_id, participant_id, payload) VALUES ($1, 'interviewer', $2)")
            .bind(&id).bind(&update).execute(&app.db).await?;
        current.doc = next;
        room.relay(0, binary(Message::Sync(SyncMessage::Update(update))));
        return Ok(StatusCode::NO_CONTENT);
    }
    let mut next = data.clone();
    match control {
        Control::Admit if next.guest_ticket.is_some() => next.admitted = true,
        Control::Start if next.started_at.is_none() => next.started_at = Some(now()),
        Control::End => next.ended_at = Some(now()),
        Control::Language { language } if LANGUAGES.contains(&language.as_str()) => {
            next.language = language
        }
        Control::Coedit { enabled } => {
            if enabled != next.coedit {
                next.edit_epoch += 1;
                next.coedit = enabled;
            }
        }
        Control::Question { title, body, url }
            if title.chars().count() <= 120
                && body.len() <= 10_000
                && url.len() <= 1000
                && (url.is_empty() || url.starts_with("https://")) =>
        {
            next.question_title = title;
            next.question_body = body;
            next.question_url = url;
        }
        Control::Feedback { text } if !text.trim().is_empty() && text.len() <= 8_000 => {
            next.feedback = text
        }
        _ => return Err(bad("That change could not be applied.")),
    }
    sqlx::query("UPDATE interviews SET admitted=$2, coedit=$3, edit_epoch=$4, language=$5, question_title=$6, question_body=$7, question_url=$8, feedback=$9, started_at=$10, ended_at=$11 WHERE id=$1")
        .bind(&id).bind(next.admitted).bind(next.coedit).bind(next.edit_epoch).bind(&next.language)
        .bind(&next.question_title).bind(&next.question_body).bind(&next.question_url).bind(&next.feedback)
        .bind(next.started_at).bind(next.ended_at).execute(&app.db).await?;
    *data = next;
    room.notify_view_changed();
    Ok(StatusCode::NO_CONTENT)
}

pub async fn report(
    State(app): State<App>,
    Path(id): Path<String>,
    Query(query): Query<Ticket>,
) -> ApiResult<Json<serde_json::Value>> {
    let room = room(&app, &id).await?;
    let current = room.state.lock().await;
    let data = current.interview.as_ref().ok_or_else(forbidden)?;
    let role = data.role(&query.ticket).ok_or_else(forbidden)?;
    if role == Participant::Candidate && !data.admitted {
        return Err(forbidden());
    }
    if data.ended_at.is_none() {
        return Err(bad("The report opens when the interview ends."));
    }
    let expired = data.purged || data.expired(app.grace);
    if data.guest_expired(role, app.grace) {
        return Err(ApiError(StatusCode::GONE, "This guest report has expired."));
    }
    let mut drafts = serde_json::Map::new();
    if !expired {
        let txn = current.doc.transact();
        for mode in LANGUAGES {
            if let Some(text) = txn.get_text(format!("code:{mode}")) {
                drafts.insert(mode.into(), json!(text.get_string(&txn)));
            }
        }
    }
    let runs = if expired {
        Vec::new()
    } else {
        crate::execution::history(&app.db, &id).await?
    };
    let mut view = serde_json::to_value(data.view()).expect("room view is serializable");
    if expired {
        view["guestName"] = json!(null);
        view["questionBody"] = json!("");
        view["questionUrl"] = json!("");
    }
    let expires_at = if data.retained() {
        data.guest_expiry(role, app.grace)
    } else {
        data.ended_at.map(|end| end + app.grace)
    };
    Ok(Json(json!({
        "room":view, "drafts": drafts, "runs": runs, "feedback": if expired { "" } else { &data.feedback },
        "expiresAt": expires_at,
        "canClaim": !expired && data.account_id(role).is_none(),
        "canRetry": role == Participant::Candidate && !expired && data.guest_id.is_some() && !data.question_title.trim().is_empty(),
        "expired": expired,
    })))
}

pub async fn claim(
    State(app): State<App>,
    Path(id): Path<String>,
    Query(query): Query<Ticket>,
    headers: HeaderMap,
) -> ApiResult<StatusCode> {
    let user = account(&headers, &app.db).await?.ok_or_else(forbidden)?;
    let room = room(&app, &id).await?;
    let mut current = room.state.lock().await;
    let data = current.interview.as_mut().ok_or_else(forbidden)?;
    let role = data.role(&query.ticket).ok_or_else(forbidden)?;
    if (role == Participant::Candidate && !data.admitted)
        || data.expired(app.grace)
        || data.guest_expired(role, app.grace)
        || data.purged
        || data.ended_at.is_none()
        || data.account_id(role).is_some_and(|id| id != user.id)
    {
        return Err(forbidden());
    }
    let claim = match role {
        Participant::Interviewer => {
            "UPDATE interviews SET host_id=$2, host_retains=TRUE WHERE id=$1 RETURNING *"
        }
        Participant::Candidate => "UPDATE interviews SET guest_id=$2 WHERE id=$1 RETURNING *",
        Participant::Observer => return Err(forbidden()),
    };
    *data = sqlx::query_as(claim)
        .bind(id)
        .bind(&user.id)
        .fetch_one(&app.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn purge(app: &App) -> anyhow::Result<()> {
    let rooms: Vec<_> = app.rooms.read().await.values().cloned().collect();
    for room in rooms {
        let mut current = room.state.lock().await;
        let Some(data) = current.interview.as_mut() else {
            continue;
        };
        if data.purged {
            continue;
        }
        if data.host_id.is_none()
            && !data.retained()
            && data.ended_at.is_none()
            && data.opened_ms / 1000 + UNSAVED_ROOM_SECONDS <= now()
        {
            let ended_at = data.opened_ms / 1000 + UNSAVED_ROOM_SECONDS;
            sqlx::query("UPDATE interviews SET ended_at=$2 WHERE id=$1")
                .bind(&data.id)
                .bind(ended_at)
                .execute(&app.db)
                .await?;
            data.ended_at = Some(ended_at);
            room.notify_view_changed();
        }
        if !data.expired(app.grace) {
            continue;
        }
        let mut txn = app.db.begin().await?;
        sqlx::query("DELETE FROM replay_feedback WHERE room_id=$1")
            .bind(&data.id)
            .execute(&mut *txn)
            .await?;
        sqlx::query("DELETE FROM code_runs WHERE room_id=$1")
            .bind(&data.id)
            .execute(&mut *txn)
            .await?;
        sqlx::query("DELETE FROM doc_updates WHERE room_id=$1")
            .bind(&data.id)
            .execute(&mut *txn)
            .await?;
        sqlx::query("DELETE FROM doc_snapshots WHERE room_id=$1")
            .bind(&data.id)
            .execute(&mut *txn)
            .await?;
        if data.host_id.is_none() {
            let id = data.id.clone();
            sqlx::query("DELETE FROM interviews WHERE id=$1")
                .bind(&id)
                .execute(&mut *txn)
                .await?;
            txn.commit().await?;
            data.purged = true;
            current.doc = yrs::Doc::new();
            drop(current);
            app.rooms.write().await.remove(&id);
            continue;
        }
        sqlx::query("UPDATE interviews SET guest_name=NULL, guest_ticket=NULL, question_body='', question_url='', feedback='', purged=TRUE WHERE id=$1")
            .bind(&data.id).execute(&mut *txn).await?;
        txn.commit().await?;
        data.guest_name = None;
        data.guest_ticket = None;
        data.question_body.clear();
        data.question_url.clear();
        data.feedback.clear();
        data.purged = true;
        current.doc = yrs::Doc::new();
    }
    Ok(())
}

pub async fn load_interviews(db: &PgPool) -> anyhow::Result<Vec<(String, std::sync::Arc<Room>)>> {
    let mut rooms = Vec::new();
    for data in sqlx::query_as::<_, Interview>("SELECT * FROM interviews")
        .fetch_all(db)
        .await?
    {
        let doc = if data.purged {
            yrs::Doc::new()
        } else {
            load_doc(db, &data.id).await?
        };
        rooms.push((data.id.clone(), Room::shared(doc, Some(data))));
    }
    Ok(rooms)
}

pub fn starter_snapshot() -> Vec<u8> {
    use yrs::Text;
    let doc = yrs::Doc::new();
    for (mode, starter) in [
        ("plain", ""),
        (
            "python",
            "def solve():\n    pass\n\n\nif __name__ == \"__main__\":\n    solve()\n",
        ),
        (
            "cpp",
            "#include <iostream>\n\nint main() {\n    return 0;\n}\n",
        ),
        (
            "java",
            "class Main {\n    public static void main(String[] args) {\n    }\n}\n",
        ),
    ] {
        let text = doc.get_or_insert_text(format!("code:{mode}"));
        if !starter.is_empty() {
            text.insert(&mut doc.transact_mut(), 0, starter);
        }
    }
    let snapshot = doc
        .transact()
        .encode_state_as_update_v1(&StateVector::default());
    snapshot
}

fn format_question(language: &str, parts: [&str; 3]) -> String {
    let question = parts
        .into_iter()
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join("\n")
        .replace("\r\n", "\n")
        .replace('\r', "\n");
    if language == "plain" {
        return question;
    }
    let prefix = if language == "python" { "#" } else { "//" };
    question
        .lines()
        .map(|line| {
            let line = if language == "java" {
                line.replace("\\u", "\\ u")
            } else {
                line.to_owned()
            };
            let trailing = if language == "cpp" && line.trim_end().ends_with('\\') {
                " ⟵"
            } else {
                ""
            };
            format!("{prefix} {line}{trailing}")
        })
        .collect::<Vec<_>>()
        .join("\n")
}

#[cfg(test)]
mod tests {
    use super::format_question;

    #[test]
    fn inserts_each_question_line_as_a_comment() {
        assert_eq!(
            format_question("python", ["Title", "One\r\nTwo", ""]),
            "# Title\n# One\n# Two"
        );
    }

    #[test]
    fn prevents_question_text_from_extending_or_breaking_comments() {
        let cpp = format_question("cpp", ["Title", "Ends in slash\\", ""]);
        assert!(!cpp.trim_end().ends_with('\\'));
        let java = format_question("java", ["Title", r"Contains \u000a in prose", ""]);
        assert!(!java.contains(r"\u000a"));
    }
}

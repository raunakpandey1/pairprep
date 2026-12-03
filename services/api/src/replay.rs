use axum::{
    Json,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
};
use base64::{Engine, engine::general_purpose::STANDARD};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{FromRow, PgPool};
use uuid::Uuid;

use crate::{
    App, Room, Ticket,
    interview::{ApiError, Interview, LANGUAGES, account, bad, forbidden, room, token},
    load_doc, seed_snapshot,
};

const PAGE_SIZE: i64 = 48;

fn report_access(data: &Interview, ticket: &str, grace: i64) -> Result<bool, ApiError> {
    let role = data.role(ticket).ok_or_else(forbidden)?;
    if role == crate::Participant::Candidate && !data.admitted {
        return Err(forbidden());
    }
    if data.ended_at.is_none() {
        return Err(bad("Replay is available after the session ends."));
    }
    if data.purged || data.expired(grace) || data.guest_expired(role, grace) {
        return Err(ApiError(
            StatusCode::GONE,
            "The replay expired with the guest report.",
        ));
    }
    Ok(role == crate::Participant::Interviewer)
}

async fn bounds(db: &PgPool, data: &Interview) -> Result<(i64, i64), ApiError> {
    let (first, last): (Option<i64>, Option<i64>) = sqlx::query_as(
        "SELECT min(at_ms), max(at_ms) FROM (
            SELECT (extract(epoch FROM received_at) * 1000)::bigint AS at_ms
                FROM doc_updates WHERE room_id=$1
            UNION ALL
            SELECT created_at AS at_ms FROM code_runs WHERE room_id=$1
        ) AS events",
    )
    .bind(&data.id)
    .fetch_one(db)
    .await?;
    let start = first.map_or(data.opened_ms, |at| at.min(data.opened_ms));
    let ended = data.ended_at.expect("closed interview time") * 1000 + 999;
    let end = last.map_or(ended, |at| at.max(ended)).max(start);
    Ok((start, end))
}

#[derive(FromRow, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Note {
    id: String,
    at_ms: i64,
    language: String,
    body: String,
}

pub async fn manifest(
    State(app): State<App>,
    Path(id): Path<String>,
    Query(query): Query<Ticket>,
) -> Result<Json<Value>, ApiError> {
    let room = room(&app, &id).await?;
    let state = room.state.lock().await;
    let data = state.interview.as_ref().ok_or_else(forbidden)?;
    let host = report_access(data, &query.ticket, app.grace)?;
    let (seq, snapshot): (i64, Vec<u8>) =
        sqlx::query_as("SELECT through_seq, snapshot FROM doc_snapshots WHERE room_id=$1")
            .bind(&id)
            .fetch_one(&app.db)
            .await?;
    let (start, end) = bounds(&app.db, data).await?;
    let notes: Vec<Note> =
        sqlx::query_as("SELECT * FROM replay_feedback WHERE room_id=$1 ORDER BY at_ms,id")
            .bind(&id)
            .fetch_all(&app.db)
            .await?;
    Ok(Json(json!({
        "snapshot": STANDARD.encode(snapshot), "afterSeq": seq,
        "startMs":start, "endMs":end, "notes": notes,
        "canPublish": host && data.retry_of.is_none(),
    })))
}

#[derive(Deserialize)]
pub struct UpdateQuery {
    ticket: String,
    after: i64,
}

#[derive(FromRow)]
struct StoredEdit {
    seq: i64,
    at_ms: i64,
    participant_id: String,
    payload: Vec<u8>,
}

pub async fn updates(
    State(app): State<App>,
    Path(id): Path<String>,
    Query(query): Query<UpdateQuery>,
) -> Result<Json<Value>, ApiError> {
    let room = room(&app, &id).await?;
    let state = room.state.lock().await;
    let data = state.interview.as_ref().ok_or_else(forbidden)?;
    report_access(data, &query.ticket, app.grace)?;
    let mut edits: Vec<StoredEdit> = sqlx::query_as(
        "SELECT seq, (extract(epoch FROM received_at) * 1000)::bigint AS at_ms, participant_id, payload
         FROM doc_updates WHERE room_id=$1 AND seq > $2 ORDER BY seq LIMIT $3",
    ).bind(id).bind(query.after.max(0)).bind(PAGE_SIZE + 1).fetch_all(&app.db).await?;
    let has_more = edits.len() > PAGE_SIZE as usize;
    edits.truncate(PAGE_SIZE as usize);
    let after = if has_more {
        edits.last().map(|edit| edit.seq)
    } else {
        None
    };
    Ok(Json(json!({
        "afterSeq": after,
        "edits": edits.into_iter().map(|edit| json!({
            "seq": edit.seq, "atMs": edit.at_ms, "participant": edit.participant_id,
            "update": STANDARD.encode(edit.payload),
        })).collect::<Vec<_>>(),
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteRequest {
    at_ms: i64,
    language: String,
    body: String,
}

pub async fn publish(
    State(app): State<App>,
    Path(id): Path<String>,
    Query(query): Query<Ticket>,
    Json(input): Json<NoteRequest>,
) -> Result<(StatusCode, Json<Note>), ApiError> {
    let room = room(&app, &id).await?;
    let state = room.state.lock().await;
    let data = state.interview.as_ref().ok_or_else(forbidden)?;
    if !report_access(data, &query.ticket, app.grace)? || data.retry_of.is_some() {
        return Err(forbidden());
    }
    let body = input.body.trim();
    if body.is_empty() || body.len() > 2000 || !LANGUAGES.contains(&input.language.as_str()) {
        return Err(bad(
            "Enter feedback of up to 2,000 bytes for a supported draft.",
        ));
    }
    let (start, end) = bounds(&app.db, data).await?;
    if !(start..=end).contains(&input.at_ms) {
        return Err(bad("Choose a moment within the interview timeline."));
    }
    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM replay_feedback WHERE room_id=$1")
        .bind(&id)
        .fetch_one(&app.db)
        .await?;
    if count >= 100 {
        return Err(bad("This session has reached its feedback note limit."));
    }
    let note = sqlx::query_as("INSERT INTO replay_feedback (id, room_id, at_ms, language, body) VALUES ($1,$2,$3,$4,$5) RETURNING *")
        .bind(Uuid::new_v4().to_string()).bind(id).bind(input.at_ms).bind(input.language).bind(body)
        .fetch_one(&app.db).await?;
    Ok((StatusCode::CREATED, Json(note)))
}

pub async fn retry(
    State(app): State<App>,
    Path(original_id): Path<String>,
    Query(query): Query<Ticket>,
    headers: HeaderMap,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    let user = account(&headers, &app.db).await?.ok_or_else(forbidden)?;
    let original = room(&app, &original_id).await?;
    let state = original.state.lock().await;
    let data = state.interview.as_ref().ok_or_else(forbidden)?;
    let is_host = report_access(data, &query.ticket, app.grace)?;
    if is_host || data.guest_id.as_ref() != Some(&user.id) {
        return Err(forbidden());
    }
    if data.question_title.trim().is_empty() {
        return Err(bad("This interview has no question to retry."));
    }
    let id = Uuid::new_v4().to_string();
    let host_ticket = token();
    let mut txn = app.db.begin().await?;
    let retry: Interview = sqlx::query_as(
        "INSERT INTO interviews (id, host_id, host_ticket, retry_of, coedit, admitted,
            language, question_title, question_body, question_url)
         SELECT $1,$2,$3,id,true,true,language,question_title,question_body,question_url
         FROM interviews WHERE id=$4 RETURNING *",
    )
    .bind(&id)
    .bind(&user.id)
    .bind(&host_ticket)
    .bind(&original_id)
    .fetch_one(&mut *txn)
    .await?;
    seed_snapshot(&mut txn, &id, false).await?;
    txn.commit().await?;
    drop(state);
    let doc = load_doc(&app.db, &id).await.map_err(|error| {
        eprintln!("Retry load failed: {error:#}");
        ApiError(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not open the practice attempt.",
        )
    })?;
    app.rooms
        .write()
        .await
        .insert(id.clone(), Room::shared(doc, Some(retry)));
    Ok((
        StatusCode::CREATED,
        Json(json!({ "id": id, "ticket": host_ticket, "role": "interviewer" })),
    ))
}

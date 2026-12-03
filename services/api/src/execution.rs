use std::{
    sync::Arc,
    time::{Duration, SystemTime, UNIX_EPOCH},
};

use anyhow::{Context, Result, ensure};
use axum::{
    Json,
    extract::{Path, Query, State},
    http::StatusCode,
};
use serde::{Deserialize, Serialize};
use serde_json::json;
use sha2::{Digest, Sha256};
use sqlx::{FromRow, PgPool};
use tokio::sync::Semaphore;
use uuid::Uuid;
use yrs::{GetString, ReadTxn, Transact};

use crate::{
    App, Participant, Ticket,
    interview::{ApiError, Interview, bad, forbidden},
};

const ACCOUNT_LIMIT_PER_MINUTE: i64 = 8;
const ROOM_LIMIT: i64 = 40;
const MAX_SOURCE: usize = 48 * 1024;
const MAX_INPUT: usize = 8 * 1024;

pub struct Runner {
    client: reqwest::Client,
    endpoint: reqwest::Url,
    token: String,
    slots: Arc<Semaphore>,
}

impl Runner {
    pub fn from_env() -> Result<Option<Self>> {
        let url = std::env::var("PAIRPREP_RUNNER_URL")
            .ok()
            .filter(|value| !value.is_empty());
        let token = std::env::var("PAIRPREP_RUNNER_TOKEN")
            .ok()
            .filter(|value| !value.is_empty());
        let (url, token) = match (url, token) {
            (None, None) => return Ok(None),
            (Some(url), Some(token)) => (url, token),
            _ => anyhow::bail!("set both PAIRPREP_RUNNER_URL and PAIRPREP_RUNNER_TOKEN"),
        };
        ensure!(
            token.len() >= 32 && token.bytes().all(|c| c.is_ascii_alphanumeric()),
            "invalid runner token format"
        );
        let base = reqwest::Url::parse(&url).context("invalid runner URL")?;
        let loopback = matches!(base.host_str(), Some("127.0.0.1" | "localhost" | "[::1]"));
        ensure!(
            base.scheme() == "https"
                || (base.scheme() == "http"
                    && loopback
                    && std::env::var("APP_ENV").as_deref() == Ok("dev")),
            "a remote runner requires HTTPS"
        );
        ensure!(
            base.username().is_empty()
                && base.password().is_none()
                && base.query().is_none()
                && base.fragment().is_none(),
            "use a runner base URL without credentials or query parameters"
        );
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(27))
            .redirect(reqwest::redirect::Policy::none())
            .build()?;
        Ok(Some(Self {
            client,
            endpoint: base.join("/run")?,
            token,
            slots: Arc::new(Semaphore::new(2)),
        }))
    }

    async fn execute(&self, language: &str, source: &str, stdin: &str) -> Result<RunResult> {
        let mut response = self
            .client
            .post(self.endpoint.clone())
            .bearer_auth(&self.token)
            .json(&json!({ "language": language, "source": source, "stdin": stdin }))
            .send()
            .await?
            .error_for_status()?;
        let mut bytes = Vec::new();
        while let Some(chunk) = response.chunk().await? {
            ensure!(
                bytes.len() + chunk.len() <= 200_000,
                "runner response exceeded the limit"
            );
            bytes.extend_from_slice(&chunk);
        }
        let result: RunResult = serde_json::from_slice(&bytes)?;
        ensure!(
            matches!(
                result.status.as_str(),
                "ok" | "compile_error"
                    | "runtime_error"
                    | "timeout"
                    | "output_limit"
                    | "resource_limit"
                    | "runner_error"
            ),
            "invalid runner status"
        );
        ensure!(
            result.stdout.len() + result.stderr.len() <= 74_000,
            "invalid runner output"
        );
        ensure!(
            result.image_id.strip_prefix("sha256:").is_some_and(
                |hash| hash.len() == 64 && hash.bytes().all(|byte| byte.is_ascii_hexdigit())
            ),
            "invalid runner image ID"
        );
        Ok(result)
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RunResult {
    status: String,
    stdout: String,
    stderr: String,
    exit_code: Option<i32>,
    duration_ms: i32,
    image_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunRequest {
    language: String,
    source_sha256: String,
    stdin: String,
}

#[derive(FromRow, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Run {
    id: String,
    participant_role: String,
    language: String,
    runtime: String,
    source_sha256: String,
    source: String,
    stdin: String,
    status: String,
    stdout: String,
    stderr: String,
    exit_code: Option<i32>,
    duration_ms: Option<i32>,
    created_at: i64,
}

fn role(interview: &Interview, ticket: &str) -> Option<Participant> {
    interview
        .role(ticket)
        .filter(|role| *role != Participant::Candidate || interview.admitted)
}

pub async fn history(db: &PgPool, room_id: &str) -> Result<Vec<Run>, sqlx::Error> {
    sqlx::query_as("SELECT * FROM code_runs WHERE room_id=$1 ORDER BY created_at DESC, id DESC")
        .bind(room_id)
        .fetch_all(db)
        .await
}

pub async fn list(
    State(app): State<App>,
    Path(id): Path<String>,
    Query(query): Query<Ticket>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let room = app
        .rooms
        .read()
        .await
        .get(&id)
        .cloned()
        .ok_or_else(forbidden)?;
    let state = room.state.lock().await;
    let data = state.interview.as_ref().ok_or_else(forbidden)?;
    let role = role(data, &query.ticket).ok_or_else(forbidden)?;
    if data.purged || data.expired(app.grace) || data.guest_expired(role, app.grace) {
        return Err(forbidden());
    }
    let enabled = app.runner.is_some()
        && (data.host_id.is_some() || (role == Participant::Candidate && data.guest_id.is_some()));
    Ok(Json(
        json!({ "enabled": enabled, "runs": history(&app.db, &id).await? }),
    ))
}

pub async fn submit(
    State(app): State<App>,
    Path(id): Path<String>,
    Query(query): Query<Ticket>,
    Json(input): Json<RunRequest>,
) -> Result<(StatusCode, Json<Run>), ApiError> {
    let room = app
        .rooms
        .read()
        .await
        .get(&id)
        .cloned()
        .ok_or_else(forbidden)?;
    let state = room.state.lock().await;
    let data = state.interview.as_ref().ok_or_else(forbidden)?;
    let role = role(data, &query.ticket).ok_or_else(forbidden)?;
    if data.ended_at.is_some() || data.purged {
        return Err(bad("Run is available only during a live interview."));
    }
    if !matches!(input.language.as_str(), "python" | "cpp" | "java") {
        return Err(bad("Select Python, C++, or Java to run code."));
    }
    if input.stdin.len() > MAX_INPUT {
        return Err(bad("Standard input is limited to 8 KiB."));
    }
    if input.language != data.language {
        return Err(ApiError(
            StatusCode::CONFLICT,
            "The room changed languages. Run the active draft.",
        ));
    }

    let source = {
        let doc = state.doc.transact();
        doc.get_text(format!("code:{}", input.language))
            .map(|text| text.get_string(&doc))
            .unwrap_or_default()
    };
    if source.len() > MAX_SOURCE {
        return Err(bad("Source code is limited to 48 KiB."));
    }
    let digest = format!("{:x}", Sha256::digest(source.as_bytes()));
    if digest != input.source_sha256 {
        return Err(ApiError(
            StatusCode::CONFLICT,
            "A newer draft reached the server. Let it sync, then run again.",
        ));
    }
    let payer = match role {
        Participant::Candidate => data.guest_id.as_ref().or(data.host_id.as_ref()),
        _ => data.host_id.as_ref(),
    }
    .ok_or_else(forbidden)?;
    let runner = app.runner.clone().ok_or(ApiError(
        StatusCode::SERVICE_UNAVAILABLE,
        "Code execution is unavailable.",
    ))?;
    let permit = runner.slots.clone().try_acquire_owned().map_err(|_| {
        ApiError(
            StatusCode::SERVICE_UNAVAILABLE,
            "The runner is busy. Try again shortly.",
        )
    })?;

    let mut txn = app.db.begin().await?;
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))")
        .bind(payer)
        .execute(&mut *txn)
        .await?;
    let at = i64::try_from(
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis(),
    )
    .unwrap_or(i64::MAX);
    let recent: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM code_runs WHERE charged_account_id=$1 AND created_at > $2",
    )
    .bind(payer)
    .bind(at - 60_000)
    .fetch_one(&mut *txn)
    .await?;
    let (room_count, room_busy): (i64, bool) = sqlx::query_as(
        "SELECT count(*), coalesce(bool_or(status='running'), false) FROM code_runs WHERE room_id=$1",
    ).bind(&id).fetch_one(&mut *txn).await?;
    if recent >= ACCOUNT_LIMIT_PER_MINUTE || room_count >= ROOM_LIMIT {
        return Err(ApiError(
            StatusCode::TOO_MANY_REQUESTS,
            "Run limit reached for this account or room.",
        ));
    }
    if room_busy {
        return Err(ApiError(
            StatusCode::CONFLICT,
            "A run is already in progress in this room.",
        ));
    }

    let run_id = Uuid::new_v4().to_string();
    let runtime = match input.language.as_str() {
        "python" => "CPython 3.11",
        "cpp" => "GNU C++ 12 / C++20",
        _ => "OpenJDK 17",
    };
    let run: Run = sqlx::query_as("INSERT INTO code_runs (id, room_id, charged_account_id, participant_role, language, runtime, source_sha256, source, stdin, status, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'running',$10) RETURNING *")
        .bind(&run_id).bind(&id).bind(payer).bind(role.id()).bind(&input.language).bind(runtime)
        .bind(digest).bind(&source).bind(&input.stdin).bind(at).fetch_one(&mut *txn).await?;
    txn.commit().await?;
    drop(state);
    let db = app.db.clone();
    tokio::spawn(async move {
        let _permit = permit;
        let result = runner.execute(&input.language, &source, &input.stdin).await;
        let (status, stdout, stderr, exit_code, duration, runtime) = match result {
            Ok(result) => (
                result.status,
                result.stdout,
                result.stderr,
                result.exit_code,
                Some(result.duration_ms),
                format!("{runtime} ({})", result.image_id),
            ),
            Err(error) => {
                eprintln!("PairPrep runner request failed: {error}");
                (
                    "runner_error".into(),
                    String::new(),
                    String::new(),
                    None,
                    None,
                    runtime.into(),
                )
            }
        };
        if let Err(error) = sqlx::query("UPDATE code_runs SET status=$2, stdout=$3, stderr=$4, exit_code=$5, duration_ms=$6, runtime=$7 WHERE id=$1")
            .bind(run_id).bind(status).bind(stdout).bind(stderr).bind(exit_code).bind(duration)
            .bind(runtime).execute(&db).await {
            eprintln!("PairPrep could not save the run result: {error}");
        }
    });
    Ok((StatusCode::ACCEPTED, Json(run)))
}

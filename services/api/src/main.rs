mod accounts;
mod interview;
mod limits;
mod pilot;
mod profile;
mod replay;
mod security;
mod sessions;

use std::{collections::HashMap, net::SocketAddr, sync::Arc, time::Duration};

use anyhow::{Context, Result, ensure};
use axum::{
    Router,
    extract::{
        DefaultBodyLimit, Path, Query, State,
        ws::{Message as Frame, WebSocket, WebSocketUpgrade},
    },
    http::{HeaderMap, StatusCode, Uri, header},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use serde::Deserialize;
use serde_json::json;
use sqlx::{PgPool, postgres::PgPoolOptions};
use tokio::sync::{Mutex, RwLock, broadcast};
use tower_http::{catch_panic::CatchPanicLayer, timeout::TimeoutLayer};
use yrs::{
    Doc, ReadTxn, StateVector, Text, Transact, Update,
    sync::{Message, SyncMessage},
    updates::{decoder::Decode, encoder::Encode},
};

const MAX_FRAME: usize = 64 * 1024;
/// The largest JSON body any route accepts (feedback and questions are the
/// biggest, at a few KiB).
const MAX_BODY: usize = 64 * 1024;
const REQUEST_TIMEOUT: Duration = Duration::from_secs(20);

#[derive(Clone)]
struct App {
    rooms: Arc<RwLock<HashMap<String, Arc<Room>>>>,
    db: PgPool,
    secret: Option<String>,
    grace: i64,
    pilot: Option<Arc<pilot::Pilot>>,
    limits: Arc<limits::Limits>,
    proxy_secret: Option<String>,
}

struct Room {
    state: Mutex<RoomState>,
    events: broadcast::Sender<RoomEvent>,
}

#[derive(Clone)]
enum RoomEvent {
    ViewChanged,
    Synced { from: u64, frame: Frame },
}

struct RoomState {
    doc: Doc,
    interview: Option<interview::Interview>,
}

impl Room {
    async fn frame_for(&self, participant: Participant, grace: i64) -> Option<Frame> {
        self.state
            .lock()
            .await
            .interview
            .as_ref()
            .filter(|data| !data.purged && !data.guest_expired(participant, grace))
            .map(|data| data.live_frame(participant))
    }

    fn notify_view_changed(&self) {
        let _ = self.events.send(RoomEvent::ViewChanged);
    }

    fn relay(&self, from: u64, frame: Frame) {
        let _ = self.events.send(RoomEvent::Synced { from, frame });
    }

    fn shared(doc: Doc, interview: Option<interview::Interview>) -> Arc<Self> {
        Arc::new(Self {
            state: Mutex::new(RoomState { doc, interview }),
            events: broadcast::channel(64).0,
        })
    }
}

#[derive(Clone, Copy, PartialEq)]
enum Participant {
    Candidate,
    Interviewer,
    Observer,
}

impl Participant {
    fn id(self) -> &'static str {
        match self {
            Self::Candidate => "candidate",
            Self::Interviewer => "interviewer",
            Self::Observer => "observer",
        }
    }

    fn can_view(self, state: &RoomState) -> bool {
        state
            .interview
            .as_ref()
            .is_none_or(|interview| interview.can_view(self))
    }

    fn can_edit(self, state: &RoomState) -> bool {
        state
            .interview
            .as_ref()
            .map_or(self != Self::Observer, |interview| interview.can_edit(self))
    }
}

#[derive(Deserialize)]
struct Ticket {
    ticket: String,
}

#[tokio::main]
async fn main() -> Result<()> {
    let pilot = pilot::Pilot::from_env()?.map(Arc::new);
    let addr: SocketAddr = std::env::var("PAIRPREP_ADDR")
        .unwrap_or_else(|_| "127.0.0.1:3001".into())
        .parse()
        .context("PAIRPREP_ADDR must be a socket address")?;
    ensure!(
        pilot.is_some() || addr.ip().is_loopback(),
        "development requires a loopback address"
    );
    let secret = std::env::var("PAIRPREP_TEST_SECRET").ok();
    ensure!(
        pilot.is_none()
            || (secret.is_none() && std::env::var_os("PAIRPREP_DEV_GRACE_SECONDS").is_none()),
        "hosted mode cannot use test identities or a development expiry override"
    );
    ensure!(
        secret.as_ref().is_none_or(|secret| secret.len() >= 32),
        "use a fixture secret of at least 32 characters"
    );
    let proxy_secret = security::proxy_secret_from_env(pilot.is_some())?;
    // Local browser suites create many accounts from one address. A scale
    // above 1 multiplies every limit and is refused in hosted mode.
    let limit_scale = std::env::var("PAIRPREP_RATE_LIMIT_SCALE")
        .ok()
        .map(|value| value.parse::<u32>())
        .transpose()
        .context("PAIRPREP_RATE_LIMIT_SCALE must be a whole number")?
        .unwrap_or(1);
    ensure!(
        pilot.is_none() || limit_scale == 1,
        "hosted mode cannot raise rate limits"
    );
    let grace = std::env::var("PAIRPREP_DEV_GRACE_SECONDS")
        .ok()
        .map(|value| value.parse::<i64>())
        .transpose()?
        .unwrap_or(interview::GRACE_SECONDS);
    ensure!(
        (1..=interview::GRACE_SECONDS).contains(&grace),
        "invalid local grace window"
    );
    let db = PgPoolOptions::new()
        .max_connections(4)
        .connect(&std::env::var("DATABASE_URL").context("set DATABASE_URL")?)
        .await?;
    sqlx::migrate!().run(&db).await?;

    let mut rooms: HashMap<_, _> = interview::load_interviews(&db).await?.into_iter().collect();
    if secret.is_some() {
        for room_id in ["alpha", "beta"] {
            let mut txn = db.begin().await?;
            seed_snapshot(&mut txn, room_id, true).await?;
            txn.commit().await?;
            rooms.insert(
                room_id.into(),
                Room::shared(load_doc(&db, room_id).await?, None),
            );
        }
    }
    let app = App {
        rooms: Arc::new(RwLock::new(rooms)),
        db,
        secret,
        grace,
        pilot,
        limits: Arc::new(limits::Limits::new(limit_scale)),
        proxy_secret,
    };
    interview::purge(&app).await?;
    let purge_app = app.clone();
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(1));
        let mut ticks: u64 = 0;
        loop {
            interval.tick().await;
            ticks += 1;
            if let Err(error) = interview::purge(&purge_app).await {
                eprintln!("Guest report cleanup failed: {error:#}");
            }
            if ticks.is_multiple_of(60) {
                purge_app.limits.retain_recent();
            }
            if ticks % 600 == 1
                && let Err(error) = sessions::cleanup(&purge_app.db).await
            {
                eprintln!("Session cleanup failed: {error}");
            }
        }
    });
    let router = Router::new()
        .route("/health", get(|| async { StatusCode::NO_CONTENT }))
        .route("/signup", post(accounts::signup))
        .route("/login", post(accounts::login))
        .route("/logout", post(accounts::logout))
        .route("/me", get(accounts::me))
        .route("/profile", get(profile::profile))
        .route("/password", post(profile::change_password))
        .route("/sessions", get(profile::list_sessions))
        .route("/sessions/revoke", post(profile::revoke_sessions))
        .route("/join-codes/{code}", get(interview::lookup_code))
        .route("/rooms", post(interview::create).get(interview::list))
        .route("/rooms/{room_id}/join", post(interview::join))
        .route("/rooms/{room_id}/access", get(interview::access))
        .route("/rooms/{room_id}/control", post(interview::control))
        .route("/rooms/{room_id}/report", get(interview::report))
        .route("/rooms/{room_id}/claim", post(interview::claim))
        .route("/rooms/{room_id}/replay", get(replay::manifest))
        .route("/rooms/{room_id}/replay/updates", get(replay::updates))
        .route("/rooms/{room_id}/replay/feedback", post(replay::publish))
        .route("/rooms/{room_id}/retry", post(replay::retry))
        .route("/rooms/{room_id}/socket-ticket", post(pilot::issue))
        .route("/rooms/{room_id}/sync", get(upgrade))
        .layer(axum::middleware::from_fn_with_state(
            app.clone(),
            pilot::middleware,
        ))
        .layer(axum::middleware::from_fn_with_state(
            app.clone(),
            security::middleware,
        ))
        .layer(DefaultBodyLimit::max(MAX_BODY))
        // The timeout bounds producing a response. An upgraded WebSocket runs
        // after its response, so live rooms are unaffected.
        .layer(TimeoutLayer::with_status_code(
            StatusCode::REQUEST_TIMEOUT,
            REQUEST_TIMEOUT,
        ))
        .layer(CatchPanicLayer::custom(|_| {
            eprintln!("A request handler panicked.");
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                axum::Json(json!({ "error": "Something went wrong. Try again." })),
            )
                .into_response()
        }))
        .with_state(app);
    let listener = tokio::net::TcpListener::bind(addr).await?;
    println!("PairPrep API listening on {}", listener.local_addr()?);
    axum::serve(
        listener,
        router.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .await?;
    Ok(())
}

async fn seed_snapshot(
    txn: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    room_id: &str,
    fixture: bool,
) -> Result<(), sqlx::Error> {
    let snapshot = if fixture {
        let doc = Doc::new();
        doc.get_or_insert_text("code:plain")
            .insert(&mut doc.transact_mut(), 0, "Phase 0\n");
        doc.transact()
            .encode_state_as_update_v1(&StateVector::default())
    } else {
        interview::starter_snapshot()
    };
    sqlx::query(
        "INSERT INTO doc_snapshots (room_id, snapshot) VALUES ($1, $2) ON CONFLICT DO NOTHING",
    )
    .bind(room_id)
    .bind(snapshot)
    .execute(&mut **txn)
    .await?;
    Ok(())
}

async fn load_doc(db: &PgPool, room_id: &str) -> Result<Doc> {
    let (seq, snapshot): (i64, Vec<u8>) =
        sqlx::query_as("SELECT through_seq, snapshot FROM doc_snapshots WHERE room_id = $1")
            .bind(room_id)
            .fetch_one(db)
            .await?;
    let updates: Vec<Vec<u8>> = sqlx::query_scalar(
        "SELECT payload FROM doc_updates WHERE room_id = $1 AND seq > $2 ORDER BY seq",
    )
    .bind(room_id)
    .bind(seq)
    .fetch_all(db)
    .await?;
    let doc = Doc::new();
    {
        let mut txn = doc.transact_mut();
        for bytes in std::iter::once(snapshot).chain(updates) {
            txn.apply_update(Update::decode_v1(&bytes)?)?;
        }
    }
    Ok(doc)
}

#[derive(Deserialize)]
struct SocketQuery {
    ticket: Option<String>,
    ws_token: Option<String>,
}

async fn upgrade(
    State(app): State<App>,
    Path(room_id): Path<String>,
    Query(query): Query<SocketQuery>,
    headers: HeaderMap,
    ws: WebSocketUpgrade,
) -> Response {
    if let Some(pilot) = &app.pilot {
        if !pilot.has_origin(&headers) {
            return StatusCode::FORBIDDEN.into_response();
        }
    } else if let Some(origin) = headers.get(header::ORIGIN) {
        let local = origin
            .to_str()
            .ok()
            .and_then(|value| value.parse::<Uri>().ok())
            .is_some_and(|uri| {
                uri.scheme_str() == Some("http")
                    && matches!(uri.host(), Some("127.0.0.1" | "localhost"))
            });
        if !local {
            return StatusCode::FORBIDDEN.into_response();
        }
    }
    let Some(room) = app.rooms.read().await.get(&room_id).cloned() else {
        return StatusCode::FORBIDDEN.into_response();
    };
    let participant = if let Some(pilot) = &app.pilot {
        match query.ws_token.as_deref() {
            Some(token) => pilot.redeem(token, &room_id).await,
            None => None,
        }
    } else {
        let Some(ticket) = query.ticket else {
            return StatusCode::FORBIDDEN.into_response();
        };
        let state = room.state.lock().await;
        if let Some(data) = &state.interview {
            data.role(&ticket)
                .filter(|role| !data.purged && !data.guest_expired(*role, app.grace))
        } else {
            app.secret.as_ref().and_then(|secret| {
                [
                    Participant::Candidate,
                    Participant::Interviewer,
                    Participant::Observer,
                ]
                .into_iter()
                .find(|p| ticket == format!("{secret}.{room_id}.{}", p.id()))
            })
        }
    };
    let Some(participant) = participant else {
        return StatusCode::FORBIDDEN.into_response();
    };
    ws.max_message_size(MAX_FRAME)
        .max_frame_size(MAX_FRAME)
        .on_upgrade(move |socket| async move {
            if let Err(error) =
                serve(socket, &app.db, &room_id, &room, participant, app.grace).await
            {
                eprintln!("Room connection closed: {error:#}");
            }
        })
}

async fn serve(
    mut socket: WebSocket,
    db: &PgPool,
    room_id: &str,
    room: &Room,
    participant: Participant,
    grace: i64,
) -> Result<()> {
    let mut events = room.events.subscribe();
    let connection = next_connection_id();
    let mut upload = 0;
    let mut started_sync = false;
    let mut write_epoch = None;
    if let Some(frame) = room.frame_for(participant, grace).await {
        socket.send(frame).await?;
    }
    let mut presence = None;
    // Room messages are small and bursty; a client far beyond normal typing
    // speed is disconnected and reconnects with a fresh budget.
    let mut budget = limits::Budget::new(400, 60);

    loop {
        tokio::select! {
            incoming = socket.recv() => {
                let Some(incoming) = incoming else { break; };
                if !budget.take() {
                    socket.send(Frame::Close(None)).await.ok();
                    break;
                }
                match incoming? {
                    Frame::Binary(data) => match Message::decode_v1(&data)? {
                        Message::Sync(SyncMessage::SyncStep1(vector)) => {
                            let (update, server_vector, epoch) = {
                                let state = room.state.lock().await;
                                if !participant.can_view(&state) { continue; }
                                let txn = state.doc.transact();
                                let epoch = participant.can_edit(&state).then(|| {
                                    state.interview.as_ref().map_or(0, |data| data.edit_epoch)
                                });
                                (txn.encode_state_as_update_v1(&vector), txn.state_vector(), epoch)
                            };
                            socket.send(binary(Message::Sync(SyncMessage::SyncStep2(update)))).await?;
                            if !started_sync {
                                write_epoch = epoch;
                                if write_epoch.is_some() {
                                    socket.send(binary(Message::Sync(SyncMessage::SyncStep1(server_vector)))).await?;
                                }
                            }
                            started_sync = true;
                        }
                        Message::Sync(SyncMessage::SyncStep2(bytes) | SyncMessage::Update(bytes)) => {
                            ensure!(started_sync, "sync handshake required before uploads");
                            if let Some(seq) = save_update(db, room_id, room, (participant, write_epoch), connection, bytes).await? {
                                upload += 1;
                                socket.send(status(json!({ "type": "saved", "throughUpload": upload, "seq": seq }))).await?;
                            } else {
                                socket.send(status(json!({ "type": "resync", "reason": "read_only" }))).await?;
                            }
                        }
                        Message::Awareness(update)
                            if started_sync
                                && update.clients.len() == 1
                                && participant.can_view(&*room.state.lock().await) =>
                        {
                            let id = *update.clients.keys().next().expect("one presence entry");
                            if presence.is_none_or(|known| known == id) {
                                presence = Some(id);
                                room.relay(connection, binary(Message::Awareness(update)));
                            }
                        }
                        _ => {}
                    },
                    Frame::Close(_) => break,
                    _ => {}
                }
            }
            event = events.recv() => match event {
                Ok(RoomEvent::ViewChanged) => {
                    if let Some(frame) = room.frame_for(participant, grace).await {
                        socket.send(frame).await?;
                    }
                }
                Ok(RoomEvent::Synced { from, frame }) if from != connection => {
                    if started_sync && participant.can_view(&*room.state.lock().await) {
                        socket.send(frame).await?;
                    }
                }
                Ok(_) => {}
                Err(broadcast::error::RecvError::Closed) => break,
                Err(broadcast::error::RecvError::Lagged(_)) => {
                    // A reconnect fetches the missing state from the server.
                    break;
                }
            }
        }
    }
    if let Some(id) = presence {
        room.relay(
            connection,
            status(json!({ "type": "peerLeft", "id": id.get() })),
        );
    }
    Ok(())
}

async fn save_update(
    db: &PgPool,
    room_id: &str,
    room: &Room,
    (participant, write_epoch): (Participant, Option<i64>),
    connection: u64,
    bytes: Vec<u8>,
) -> Result<Option<i64>> {
    let mut state = room.state.lock().await;
    let current_epoch = state.interview.as_ref().map_or(0, |data| data.edit_epoch);
    if write_epoch.is_none()
        || !participant.can_edit(&state)
        || (participant == Participant::Interviewer && write_epoch != Some(current_epoch))
    {
        return Ok(None);
    }
    let update = Update::decode_v1(&bytes)?;
    // Prepare a separate document so a failed write cannot leak into the live room.
    let next = Doc::new();
    let snapshot = state
        .doc
        .transact()
        .encode_state_as_update_v1(&StateVector::default());
    {
        let mut txn = next.transact_mut();
        txn.apply_update(Update::decode_v1(&snapshot)?)?;
        txn.apply_update(update)?;
        ensure!(
            !txn.has_missing_updates(),
            "upload depends on changes the server has not received"
        );
    }
    let seq = sqlx::query_scalar(
        "INSERT INTO doc_updates (room_id, participant_id, payload) VALUES ($1, $2, $3) RETURNING seq",
    ).bind(room_id).bind(participant.id()).bind(&bytes).fetch_one(db).await?;
    state.doc = next;
    room.relay(
        connection,
        binary(Message::Sync(SyncMessage::Update(bytes))),
    );
    Ok(Some(seq))
}

fn binary(message: Message) -> Frame {
    Frame::Binary(message.encode_v1().into())
}

fn status(message: serde_json::Value) -> Frame {
    Frame::Text(message.to_string().into())
}

fn next_connection_id() -> u64 {
    use std::sync::atomic::{AtomicU64, Ordering};
    static NEXT: AtomicU64 = AtomicU64::new(1);
    NEXT.fetch_add(1, Ordering::Relaxed)
}

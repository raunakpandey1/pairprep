CREATE TABLE IF NOT EXISTS doc_snapshots (
    room_id TEXT PRIMARY KEY,
    through_seq BIGINT NOT NULL DEFAULT 0,
    snapshot BYTEA NOT NULL
);

CREATE TABLE IF NOT EXISTS doc_updates (
    seq BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    room_id TEXT NOT NULL REFERENCES doc_snapshots (room_id),
    participant_id TEXT NOT NULL,
    received_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    payload BYTEA NOT NULL
);

CREATE INDEX IF NOT EXISTS doc_updates_room_seq ON doc_updates (room_id, seq);

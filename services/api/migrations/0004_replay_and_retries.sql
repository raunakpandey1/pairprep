ALTER TABLE interviews ADD COLUMN opened_ms BIGINT;
ALTER TABLE interviews ADD COLUMN retry_of TEXT REFERENCES interviews(id);

-- Older rooms did not track creation. Use the earliest durable event available.
UPDATE interviews AS room
SET opened_ms = COALESCE(
    LEAST(
        (SELECT (extract(epoch FROM min(received_at)) * 1000)::bigint
         FROM doc_updates WHERE room_id = room.id),
        (SELECT min(created_at) FROM code_runs WHERE room_id = room.id),
        room.started_at * 1000,
        room.ended_at * 1000
    ),
    (extract(epoch FROM clock_timestamp()) * 1000)::bigint
);
ALTER TABLE interviews ALTER COLUMN opened_ms SET NOT NULL;
ALTER TABLE interviews ALTER COLUMN opened_ms SET DEFAULT (extract(epoch FROM clock_timestamp()) * 1000)::bigint;

CREATE TABLE replay_feedback (
    id TEXT PRIMARY KEY,
    room_id TEXT NOT NULL REFERENCES interviews(id),
    at_ms BIGINT NOT NULL,
    language TEXT NOT NULL CHECK (language IN ('plain', 'python', 'cpp', 'java')),
    body TEXT NOT NULL
);
CREATE INDEX replay_feedback_room_time ON replay_feedback (room_id, at_ms);

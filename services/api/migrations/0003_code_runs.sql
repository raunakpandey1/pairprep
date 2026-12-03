CREATE TABLE code_runs (
    id TEXT PRIMARY KEY,
    room_id TEXT NOT NULL REFERENCES interviews(id),
    charged_account_id TEXT NOT NULL REFERENCES accounts(id),
    participant_role TEXT NOT NULL CHECK (participant_role IN ('interviewer', 'candidate')),
    language TEXT NOT NULL CHECK (language IN ('python', 'cpp', 'java')),
    runtime TEXT NOT NULL,
    source_sha256 TEXT NOT NULL,
    source TEXT NOT NULL,
    stdin TEXT NOT NULL,
    status TEXT NOT NULL,
    stdout TEXT NOT NULL DEFAULT '',
    stderr TEXT NOT NULL DEFAULT '',
    exit_code INTEGER,
    duration_ms INTEGER,
    created_at BIGINT NOT NULL
);
CREATE INDEX code_runs_room_time ON code_runs (room_id, created_at DESC);
CREATE INDEX code_runs_account_time ON code_runs (charged_account_id, created_at DESC);
CREATE UNIQUE INDEX code_runs_one_active_per_room ON code_runs (room_id) WHERE status = 'running';

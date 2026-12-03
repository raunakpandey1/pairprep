CREATE TABLE accounts (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL
);
CREATE TABLE account_sessions (
    token TEXT PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES accounts(id),
    expires_at BIGINT NOT NULL
);
CREATE TABLE interviews (
    id TEXT PRIMARY KEY,
    host_id TEXT REFERENCES accounts(id),
    host_ticket TEXT NOT NULL,
    guest_id TEXT REFERENCES accounts(id),
    guest_ticket TEXT,
    guest_name TEXT,
    admitted BOOLEAN NOT NULL DEFAULT FALSE,
    coedit BOOLEAN NOT NULL DEFAULT FALSE,
    edit_epoch BIGINT NOT NULL DEFAULT 0,
    language TEXT NOT NULL DEFAULT 'python',
    question_title TEXT NOT NULL DEFAULT '',
    question_body TEXT NOT NULL DEFAULT '',
    question_url TEXT NOT NULL DEFAULT '',
    feedback TEXT NOT NULL DEFAULT '',
    started_at BIGINT,
    ended_at BIGINT,
    purged BOOLEAN NOT NULL DEFAULT FALSE
);

-- Store only a SHA-256 hash of each session token, and track when a session
-- was last used so idle sessions expire. Existing sessions stored raw tokens
-- and are removed, which signs everyone out once.
DROP TABLE account_sessions;
CREATE TABLE account_sessions (
    id TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
    account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    created_at BIGINT NOT NULL,
    last_seen_at BIGINT NOT NULL,
    expires_at BIGINT NOT NULL,
    device TEXT NOT NULL DEFAULT ''
);
CREATE INDEX account_sessions_account ON account_sessions (account_id, last_seen_at DESC);
CREATE INDEX account_sessions_expiry ON account_sessions (expires_at);

-- Show "member since" on profiles. Earlier accounts use their first session.
ALTER TABLE accounts ADD COLUMN created_at BIGINT;
UPDATE accounts AS account
SET created_at = COALESCE(
    (SELECT min(opened_ms) / 1000 FROM interviews
     WHERE host_id = account.id OR guest_id = account.id),
    extract(epoch FROM clock_timestamp())::bigint
);
ALTER TABLE accounts ALTER COLUMN created_at SET NOT NULL;
ALTER TABLE accounts ALTER COLUMN created_at SET DEFAULT extract(epoch FROM clock_timestamp())::bigint;

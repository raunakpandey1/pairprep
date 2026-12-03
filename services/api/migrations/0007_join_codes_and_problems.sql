-- A short code lets a candidate join without the full link. Earlier rooms
-- keep NULL and can still be joined by link.
ALTER TABLE interviews ADD COLUMN join_code TEXT UNIQUE
    CHECK (join_code IS NULL OR join_code ~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$');

-- The built-in problem a room presented, if any. The title and body columns
-- keep the rendered text, so a report stays readable if the problem changes.
ALTER TABLE interviews ADD COLUMN problem_id TEXT NOT NULL DEFAULT ''
    CHECK (problem_id ~ '^[a-z0-9-]{0,64}$');

-- PairPrep no longer runs candidate code. Interviews use one shared
-- plain-text editor, so new rooms default to it. Existing rooms keep their
-- language value so their drafts still open in reports and replays.
DROP TABLE IF EXISTS code_runs;
ALTER TABLE interviews ALTER COLUMN language SET DEFAULT 'plain';

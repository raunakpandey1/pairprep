-- Preserve the old expiry rule for previously created interviews. New
-- authenticated hosts and guests who save a report can retain its content.
ALTER TABLE interviews ADD COLUMN host_retains BOOLEAN NOT NULL DEFAULT FALSE;

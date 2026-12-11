-- When an upload reserved its place here. Null once the file is stored in R2 (data-schema.md §2.9).
ALTER TABLE blobs ADD COLUMN pending_since INTEGER;
CREATE INDEX blobs_pending ON blobs(tree_id) WHERE pending_since IS NOT NULL;
-- Counts one account's uploads of the last day, through its devices.
CREATE INDEX blobs_uploader ON blobs(uploaded_by, created_at);

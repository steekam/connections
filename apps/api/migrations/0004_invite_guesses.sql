-- Wrong proofs against one invite: after a few it stops working (WP-14).
ALTER TABLE invites ADD COLUMN failed_count INTEGER NOT NULL DEFAULT 0;
CREATE INDEX invites_target ON invites(target_id);

-- The phone's recent activity, when the person ticked "Include my recent activity" on the feedback
-- form (brief 39). Allow-listed events and bucket labels with trace ids, never names or content.
ALTER TABLE feedback ADD COLUMN activity TEXT;

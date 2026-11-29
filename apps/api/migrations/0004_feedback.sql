-- Feedback people send on purpose (brief 39). `message` is their own words, not tree content,
-- and `context` is the allow-listed technical details. Nothing here names who sent it.
CREATE TABLE feedback (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at       INTEGER NOT NULL,
  kind             TEXT NOT NULL CHECK (kind IN ('problem', 'idea', 'question')),
  rating           INTEGER CHECK (rating BETWEEN 1 AND 5),
  message          TEXT NOT NULL,
  context          TEXT NOT NULL,
  emailed_at       INTEGER                      -- NULL: read it here, no email went out
);

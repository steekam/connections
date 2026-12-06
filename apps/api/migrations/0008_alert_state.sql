-- When each kind of alert email was last sent, so a lasting problem sends one email per cooldown
-- (apps/api/src/alerts). Kinds are fixed words such as `server_errors`; no account data.
CREATE TABLE alert_state (
  kind     TEXT PRIMARY KEY,
  sent_at  INTEGER NOT NULL
);

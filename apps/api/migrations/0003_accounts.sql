-- Accounts, passkeys, devices and pairing (data-schema.md §3.1, WP-08). Nothing real is stored
-- in the 0001 tables yet, so sessions and devices are rebuilt rather than altered.

ALTER TABLE password_logins ADD COLUMN failed_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE password_logins ADD COLUMN locked_until INTEGER;

CREATE UNIQUE INDEX recovery_kits_kit_id ON recovery_kits(kit_id);

-- Guessing limits, also for logins that do not exist, so that they cannot be told apart.
CREATE TABLE auth_failures (
  key_hash         BLOB PRIMARY KEY,            -- HMAC of what was guessed at
  failed_count     INTEGER NOT NULL,
  locked_until     INTEGER
);

CREATE TABLE webauthn_challenges (              -- single use, short lived
  challenge_hash   BLOB PRIMARY KEY,
  expires_at       INTEGER NOT NULL
);

CREATE TABLE account_emails (                   -- security notices only (brief 28); optional
  account_id       TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  email            TEXT NOT NULL,
  verified_at      INTEGER
);

CREATE TABLE device_certificates (              -- every certificate is kept (review 2, F4)
  device_id        TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  identity_pk      BLOB NOT NULL,
  certificate      BLOB NOT NULL,
  created_at       INTEGER NOT NULL,
  PRIMARY KEY (device_id, identity_pk)
);
INSERT INTO device_certificates (device_id, identity_pk, certificate, created_at)
  SELECT d.id, a.sign_pk, d.certificate, d.created_at FROM devices d JOIN accounts a ON a.id = d.account_id;
ALTER TABLE devices DROP COLUMN certificate;

CREATE TABLE account_identities (               -- every identity the account has had
  account_id       TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  sign_pk          BLOB NOT NULL,
  box_pk           BLOB NOT NULL,
  created_at       INTEGER NOT NULL,
  retired_at       INTEGER,
  PRIMARY KEY (account_id, sign_pk)
);
INSERT INTO account_identities (account_id, sign_pk, box_pk, created_at)
  SELECT id, sign_pk, box_pk, created_at FROM accounts;

DROP TABLE sessions;
CREATE TABLE sessions (
  token_hash       BLOB PRIMARY KEY,            -- SHA-256 of the session token
  account_id       TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  device_id        TEXT REFERENCES devices(id) ON DELETE CASCADE, -- NULL only for 'enrolment'
  kind             TEXT NOT NULL CHECK (kind IN ('full','enrolment')),
  created_at       INTEGER NOT NULL,
  expires_at       INTEGER NOT NULL
);
CREATE INDEX sessions_account ON sessions(account_id);

CREATE TABLE device_pairings (                  -- the QR flow; gone after two minutes
  request_id       TEXT PRIMARY KEY,
  proof_hash       BLOB NOT NULL,
  account_id       TEXT REFERENCES accounts(id) ON DELETE CASCADE,
  sealed           BLOB,
  expires_at       INTEGER NOT NULL
);

-- Trusted-relative recovery (docs/architecture/trusted-recovery.md). Nothing was ever stored in the
-- 0001 recovery tables (the routes did not exist), so they are rebuilt rather than altered.
-- Row budget (free plan): per owner 1 set + up to 5 shares + up to 5 helper invites; per request
-- 1 request + up to 5 responses + up to 2 cancellations, deleted 30 days after the request.

-- The newest set's number never falls, even after the set is removed: trustees refuse an older one.
ALTER TABLE accounts ADD COLUMN recovery_generation INTEGER NOT NULL DEFAULT 0;

DROP TABLE recovery_responses;
DROP TABLE recovery_requests;
DROP TABLE recovery_shares;

CREATE TABLE recovery_sets (                    -- the current set; a new one replaces it
  account_id       TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  set_id           TEXT NOT NULL,
  generation       INTEGER NOT NULL,            -- rises with every set
  threshold        INTEGER NOT NULL,
  delay_seconds    INTEGER NOT NULL,
  wrapped_umk      BLOB NOT NULL,               -- the master key under the set's secret
  created_at       INTEGER NOT NULL
);

CREATE TABLE recovery_shares (
  account_id       TEXT NOT NULL REFERENCES recovery_sets(account_id) ON DELETE CASCADE,
  trustee_id       TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  sealed_share     BLOB NOT NULL,               -- owner-signed share sealed to the trustee's box key
  accepted_at      INTEGER,                     -- the trustee's phone checked it and kept it
  created_at       INTEGER NOT NULL,
  PRIMARY KEY (account_id, trustee_id)
);
CREATE INDEX recovery_shares_trustee ON recovery_shares(trustee_id);

CREATE TABLE recovery_requests (
  id               TEXT PRIMARY KEY,
  account_id       TEXT NOT NULL,               -- no foreign key: unknown accounts get a row of the same shape
  set_id           TEXT NOT NULL,               -- empty when the account has no set
  request_pk       BLOB NOT NULL,               -- X25519 key of the new phone
  proof_hash       BLOB NOT NULL,               -- SHA-256 of the proof only that phone can make
  status           TEXT NOT NULL CHECK (status IN ('waiting','cancelled','completed')),
  created_at       INTEGER NOT NULL,
  release_after    INTEGER NOT NULL,            -- created_at + the set's wait, or now once the owner confirmed
  owner_approval   BLOB,                        -- the owner's signed "this is me"
  owner_approved_at INTEGER,
  collected_at     INTEGER                      -- first time the new phone took the shares; its proof works for an hour after
);
CREATE INDEX recovery_requests_account ON recovery_requests(account_id, created_at);
CREATE INDEX recovery_requests_created ON recovery_requests(created_at);

CREATE TABLE recovery_responses (
  request_id       TEXT NOT NULL REFERENCES recovery_requests(id) ON DELETE CASCADE,
  trustee_id       TEXT NOT NULL,
  resealed_share   BLOB NOT NULL,               -- the share sealed to the request key
  approval         BLOB NOT NULL,               -- the trustee's signature over this request
  created_at       INTEGER NOT NULL,
  PRIMARY KEY (request_id, trustee_id)
);

CREATE TABLE recovery_cancellations (           -- by trustees; the owner's devices cancel alone
  request_id       TEXT NOT NULL REFERENCES recovery_requests(id) ON DELETE CASCADE,
  trustee_id       TEXT NOT NULL,
  created_at       INTEGER NOT NULL,
  PRIMARY KEY (request_id, trustee_id)
);

CREATE TABLE helper_invites (                   -- the link that asks someone to be a trusted person
  id               TEXT PRIMARY KEY,
  account_id       TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  proof_hash       BLOB NOT NULL,
  sealed_payload      BLOB NOT NULL,               -- who is asking, under the link key
  expires_at       INTEGER NOT NULL,
  revoked_at       INTEGER,
  failed_count     INTEGER NOT NULL DEFAULT 0,
  redeemed_by      TEXT REFERENCES accounts(id) ON DELETE SET NULL,
  binding_mac      BLOB,
  redeemed_at      INTEGER,
  created_at       INTEGER NOT NULL
);
CREATE INDEX helper_invites_account ON helper_invites(account_id);

-- Server metadata schema from docs/architecture/data-schema.md §3.1.
-- Ciphertext and routing metadata only: no names, dates, places, titles or email addresses.

-- Identity -----------------------------------------------------------------
CREATE TABLE accounts (
  id               TEXT PRIMARY KEY,            -- random, base32
  login_hash       BLOB UNIQUE,                 -- HMAC-SHA256(server pepper, normalised email/phone); NULL for passkey-only accounts
  sign_pk          BLOB NOT NULL,               -- Ed25519 identity public key (32 B)
  box_pk           BLOB NOT NULL,               -- X25519 identity public key (32 B)
  key_bundle       BLOB NOT NULL,               -- identity secret keys encrypted under the user master key
  key_bundle_ver   INTEGER NOT NULL DEFAULT 1,
  created_at       INTEGER NOT NULL,
  deleted_at       INTEGER
);

CREATE TABLE password_logins (
  account_id       TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  kdf_salt         BLOB NOT NULL,               -- 16 B
  kdf_opslimit     INTEGER NOT NULL,
  kdf_memlimit     INTEGER NOT NULL,
  auth_verifier    BLOB NOT NULL,               -- SHA-256 of the auth half of the Argon2id output
  wrapped_umk      BLOB NOT NULL,               -- user master key wrapped by the password key
  updated_at       INTEGER NOT NULL
);

CREATE TABLE passkeys (
  credential_id    BLOB PRIMARY KEY,
  account_id       TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  public_key       BLOB NOT NULL,               -- COSE key for WebAuthn assertions
  sign_count       INTEGER NOT NULL DEFAULT 0,
  prf_salt         BLOB,                        -- 32 B, input to the PRF extension
  wrapped_umk      BLOB,                        -- NULL if the authenticator has no PRF
  created_at       INTEGER NOT NULL,
  last_used_at     INTEGER
);
CREATE INDEX passkeys_account ON passkeys(account_id);

CREATE TABLE recovery_kits (
  account_id       TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  kit_id           BLOB NOT NULL,               -- public half printed on the kit, used to look the kit up
  auth_verifier    BLOB NOT NULL,
  wrapped_umk      BLOB NOT NULL,
  created_at       INTEGER NOT NULL
);

CREATE TABLE recovery_shares (
  account_id       TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  set_id           TEXT NOT NULL,               -- one set per configuration
  trustee_id       TEXT NOT NULL REFERENCES accounts(id),
  threshold        INTEGER NOT NULL,
  sealed_share     BLOB NOT NULL,               -- Shamir share sealed to the trustee's box_pk
  created_at       INTEGER NOT NULL,
  PRIMARY KEY (account_id, set_id, trustee_id)
);

CREATE TABLE recovery_requests (
  id               TEXT PRIMARY KEY,
  account_id       TEXT NOT NULL REFERENCES accounts(id),
  set_id           TEXT NOT NULL,
  ephemeral_pk     BLOB NOT NULL,               -- X25519 key of the new device
  status           TEXT NOT NULL CHECK (status IN ('waiting','ready','cancelled','completed','expired')),
  created_at       INTEGER NOT NULL,
  release_after    INTEGER NOT NULL             -- created_at + 72 h cancel window
);

CREATE TABLE recovery_responses (
  request_id       TEXT NOT NULL REFERENCES recovery_requests(id) ON DELETE CASCADE,
  trustee_id       TEXT NOT NULL,
  resealed_share   BLOB NOT NULL,               -- share re-sealed to ephemeral_pk
  created_at       INTEGER NOT NULL,
  PRIMARY KEY (request_id, trustee_id)
);

CREATE TABLE devices (
  id               TEXT PRIMARY KEY,
  account_id       TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  sign_pk          BLOB NOT NULL,               -- Ed25519 device key
  certificate      BLOB NOT NULL,               -- identity signature over (device id, sign_pk, created_at)
  created_at       INTEGER NOT NULL,
  last_seen_day    INTEGER,                     -- day granularity only
  revoked_at       INTEGER
);
CREATE INDEX devices_account ON devices(account_id);

CREATE TABLE sessions (
  token_hash       BLOB PRIMARY KEY,            -- SHA-256 of the bearer token
  account_id       TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  device_id        TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  created_at       INTEGER NOT NULL,
  expires_at       INTEGER NOT NULL
);

-- Trees and access ---------------------------------------------------------
CREATE TABLE trees (
  id               TEXT PRIMARY KEY,
  created_by       TEXT NOT NULL REFERENCES accounts(id),
  current_epoch    INTEGER NOT NULL DEFAULT 1,
  created_at       INTEGER NOT NULL,
  deleted_at       INTEGER
);

CREATE TABLE tree_members (
  tree_id          TEXT NOT NULL REFERENCES trees(id) ON DELETE CASCADE,
  account_id       TEXT NOT NULL REFERENCES accounts(id),
  role             TEXT NOT NULL CHECK (role IN ('owner','editor','viewer')),
  added_at         INTEGER NOT NULL,
  PRIMARY KEY (tree_id, account_id)
);
CREATE INDEX tree_members_account ON tree_members(account_id);

CREATE TABLE tree_group_grants (
  tree_id          TEXT NOT NULL REFERENCES trees(id) ON DELETE CASCADE,
  group_id         TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  role             TEXT NOT NULL CHECK (role IN ('editor','viewer')),
  added_at         INTEGER NOT NULL,
  PRIMARY KEY (tree_id, group_id)
);

CREATE TABLE tree_key_wraps (
  tree_id          TEXT NOT NULL REFERENCES trees(id) ON DELETE CASCADE,
  epoch            INTEGER NOT NULL,
  recipient_kind   TEXT NOT NULL CHECK (recipient_kind IN ('account','group')),
  recipient_id     TEXT NOT NULL,
  wrapped_key      BLOB NOT NULL,               -- crypto_box_seal(tree key, recipient box_pk)
  created_at       INTEGER NOT NULL,
  PRIMARY KEY (tree_id, epoch, recipient_kind, recipient_id)
);

CREATE TABLE tree_keyrings (                   -- all earlier epoch keys, encrypted under the current epoch key
  tree_id          TEXT NOT NULL REFERENCES trees(id) ON DELETE CASCADE,
  epoch            INTEGER NOT NULL,
  sealed_keyring   BLOB NOT NULL,
  PRIMARY KEY (tree_id, epoch)
);

CREATE TABLE membership_log (                  -- signed, hash-chained; see crypto-design §6
  stream_kind      TEXT NOT NULL CHECK (stream_kind IN ('tree','group')),
  stream_id        TEXT NOT NULL,
  seq              INTEGER NOT NULL,
  prev_hash        BLOB NOT NULL,
  event            BLOB NOT NULL,               -- CBOR {type, subject account, role, epoch, at}; plaintext, server already knows these facts
  signer_device_id TEXT NOT NULL REFERENCES devices(id),
  signature        BLOB NOT NULL,
  created_at       INTEGER NOT NULL,
  PRIMARY KEY (stream_kind, stream_id, seq)
);

-- Groups -------------------------------------------------------------------
CREATE TABLE groups (
  id               TEXT PRIMARY KEY,
  created_by       TEXT NOT NULL REFERENCES accounts(id),
  current_epoch    INTEGER NOT NULL DEFAULT 1,
  box_pk           BLOB NOT NULL,               -- X25519 group key for the current epoch
  sealed_profile   BLOB NOT NULL,               -- group name/description, encrypted under the group key
  created_at       INTEGER NOT NULL
);

CREATE TABLE group_members (
  group_id         TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  account_id       TEXT NOT NULL REFERENCES accounts(id),
  role             TEXT NOT NULL CHECK (role IN ('admin','member')),
  added_at         INTEGER NOT NULL,
  PRIMARY KEY (group_id, account_id)
);

CREATE TABLE group_key_wraps (
  group_id         TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  epoch            INTEGER NOT NULL,
  account_id       TEXT NOT NULL,
  wrapped_secret   BLOB NOT NULL,               -- crypto_box_seal(group secret, member box_pk)
  PRIMARY KEY (group_id, epoch, account_id)
);

-- Invites ------------------------------------------------------------------
CREATE TABLE invites (
  id               TEXT PRIMARY KEY,            -- public part of the link
  target_kind      TEXT NOT NULL CHECK (target_kind IN ('tree','group')),
  target_id        TEXT NOT NULL,
  role             TEXT NOT NULL,
  created_by       TEXT NOT NULL REFERENCES accounts(id),
  proof_hash       BLOB NOT NULL,               -- hash of the proof derived from the fragment secret
  sealed_payload   BLOB NOT NULL,               -- inviter identity + (view-link mode only) tree key, encrypted under the link key
  mode             TEXT NOT NULL CHECK (mode IN ('join','view')),
  requires_approval INTEGER NOT NULL DEFAULT 1,
  max_uses         INTEGER NOT NULL DEFAULT 1,
  uses             INTEGER NOT NULL DEFAULT 0,
  expires_at       INTEGER NOT NULL,
  revoked_at       INTEGER,
  created_at       INTEGER NOT NULL
);

CREATE TABLE invite_redemptions (
  invite_id        TEXT NOT NULL REFERENCES invites(id) ON DELETE CASCADE,
  account_id       TEXT NOT NULL REFERENCES accounts(id),
  binding_mac      BLOB NOT NULL,               -- MAC over the invitee's public keys, keyed by the link secret
  status           TEXT NOT NULL CHECK (status IN ('pending','approved','declined')),
  created_at       INTEGER NOT NULL,
  decided_at       INTEGER,
  PRIMARY KEY (invite_id, account_id)
);

-- Blobs --------------------------------------------------------------------
CREATE TABLE blobs (
  id               TEXT PRIMARY KEY,
  tree_id          TEXT NOT NULL REFERENCES trees(id) ON DELETE CASCADE,
  padded_bytes     INTEGER NOT NULL,
  uploaded_by      TEXT NOT NULL REFERENCES devices(id),
  created_at       INTEGER NOT NULL,
  deleted_at       INTEGER
);
CREATE INDEX blobs_tree ON blobs(tree_id);

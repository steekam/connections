-- One sealed record per account: each tree's newest verified log head, locked with a key the
-- server never has. The version rises by one with every write and is bound into the ciphertext.
CREATE TABLE account_vaults (
  account_id       TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  version          INTEGER NOT NULL,
  sealed           BLOB NOT NULL,
  updated_at       INTEGER NOT NULL
);

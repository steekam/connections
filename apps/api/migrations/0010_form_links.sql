-- "Ask for their side": a drop box for answers from relatives who have no account. A link row holds
-- the hash of the token in the link and never which person the link is about; an answer row holds
-- bytes sealed to a key only the keeper's phone has. A link takes at most 5 answers.

CREATE TABLE form_links (
  id               TEXT PRIMARY KEY,
  tree_id          TEXT NOT NULL REFERENCES trees(id) ON DELETE CASCADE,
  created_by       TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  token_hash       BLOB NOT NULL UNIQUE,        -- SHA-256 of the token in the link
  expires_at       INTEGER NOT NULL,            -- no answer is taken after this
  created_at       INTEGER NOT NULL
);
CREATE INDEX form_links_created_by ON form_links(created_by);

CREATE TABLE form_answers (
  id               TEXT PRIMARY KEY,
  link_id          TEXT NOT NULL REFERENCES form_links(id) ON DELETE CASCADE,
  sealed_payload   BLOB NOT NULL,
  created_at       INTEGER NOT NULL
);
CREATE INDEX form_answers_link ON form_answers(link_id);

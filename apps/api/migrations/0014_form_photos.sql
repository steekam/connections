-- Photos a relative sends with an answer (0010). Each is a sealed file in R2 at
-- `form/<link id>/<id>`. A row outlives its link and its answer until that file is deleted, so
-- neither id is a foreign key.

CREATE TABLE form_photos (
  id               TEXT PRIMARY KEY,
  link_id          TEXT NOT NULL,
  answer_id        TEXT,                        -- NULL until the answer it goes with is sent
  stored           INTEGER NOT NULL DEFAULT 0,  -- 1 once the whole file is in R2
  created_at       INTEGER NOT NULL
);
CREATE INDEX form_photos_link ON form_photos(link_id);
CREATE INDEX form_photos_answer ON form_photos(answer_id);

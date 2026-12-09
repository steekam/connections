-- The keeper's record of a link (the key that opens its answers and the person it is about),
-- sealed with the account's vault key so that another phone of the same account can collect.
-- The server cannot read it. NULL for links made before this.

ALTER TABLE form_links ADD COLUMN sealed_record BLOB;

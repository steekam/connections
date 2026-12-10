-- The newcomer's signature over their own account and keys, made with a key from the invite link, so
-- that owners without the link can check them. Null from an app too old to sign.
ALTER TABLE invite_redemptions ADD COLUMN signature BLOB;

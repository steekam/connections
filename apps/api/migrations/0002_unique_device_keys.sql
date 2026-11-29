-- No two devices share a signing key, whoever asks first (crypto review 3, M1).
CREATE UNIQUE INDEX devices_sign_pk ON devices(sign_pk);

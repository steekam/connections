# @tawi/crypto formats, version 1

This file lists every byte layout and key derivation in the package. `test/vectors.json` holds a
fixed example of each, with the test secrets needed to reproduce it. A change to any layout needs a
new version byte (or a new text prefix) and new vectors.

Version 1 was revised after crypto review #1 (docs/architecture/crypto-review-1.md), before any
data existed in these formats. The rule above applies from the first release.

## 1. Rules

**Primitives** (all from libsodium unless stated):

| Name below | Function |
|---|---|
| `AEAD(key, plaintext, ad)` | XChaCha20-Poly1305 IETF, 24-byte random nonce, 16-byte tag |
| `kdf(key, id, ctx, len=32)` | `crypto_kdf_derive_from_key`, 8-byte context |
| `H(msg)`, `H_k(msg)` | BLAKE2b-256 (`crypto_generichash`), unkeyed or keyed with `k` |
| `sealed(msg, pk)` | `crypto_box_seal` to an X25519 public key |
| `sig(msg)` | Ed25519 detached, 64 bytes |
| `Argon2id(len, secret, salt, ops, mem)` | `crypto_pwhash`, `ALG_ARGON2ID13` (sumo build) |
| `stream(key, data, ad)` | `crypto_secretstream_xchacha20poly1305`, §5 |
| SHA-256 | WebCrypto (kit checksum and invite proof hash only) |

**Encoding.** Integers are unsigned big-endian (`u8`, `u16`, `u32`, `u64`; a `u64` must be at most
2^53 − 1). `str` is a `u16` byte length then UTF-8. `id` is a `str` of 1–64 characters from
`[0-9A-Za-z_-]`. `bytes32` is a `u32` length then the bytes. A reader rejects truncated input and
trailing bytes.

**Prefix.** Every binary format starts with `format u8, version u8`. The version is `1`. For the
formats carried in a sealed box (`02`, `0c`, `0d`), the prefix is inside the box.

| format | name | format | name |
|---|---|---|---|
| `01` | envelope | `08` | blob |
| `02` | tree key wrap | `09` | blob key |
| `03` | keyring | `0a` | local record |
| `04` | user master key wrap | `0b` | invite payload |
| `05` | key bundle | `0c` | recovery share |
| `06` | device certificate | `0d` | device link |
| `07` | key wrap | `0e` | backup |

**Labels and signatures.** `label(name)` is the bytes `tawi:<name>:v1` then `0x00`. A signature
always covers `label(purpose) ‖ payload`, so a signature for one purpose never verifies for
another. `sign()` accepts purposes matching `[a-z0-9-]{1,32}` except the reserved `envelope` and
`device-cert`.

In the layouts below, `header` means every byte before the nonce unless stated otherwise, and
`nonce ‖ ct` is the AEAD nonce then ciphertext and tag.

## 2. Key hierarchy

```
UMK (32 random bytes)
 ├─ vault key    = kdf(UMK, 1, "vault___")
 ├─ local KEK    = kdf(UMK, 2, "local___")     wraps the per-device random local key
 └─ bundle key   = kdf(UMK, 4, "bundle__")     encrypts the identity secrets

TK_e (32 random bytes per tree and epoch e ≥ 1)
 ├─ doc          = kdf(TK_e, 1, "treedoc_")    updates and snapshots
 ├─ inbox        = kdf(TK_e, 2, "inbox___")
 ├─ ref          = kdf(TK_e, 3, "sameref_")    reserved for same-person references
 ├─ ring         = kdf(TK_e, 4, "keyring_")
 └─ blob-key     = kdf(TK_e, 5, "blobkey_")

password:  out(64)  = Argon2id(64, NFC(password), salt(16), ops, mem)
           KEK = out[0..32]      authKey = out[32..64] (sent to the server)
passkey:   PRF salt = H(label("passkey-prf-salt"))            one value for the whole app
           KEK = kdf(PRF output(32), 1, "passkey_")
social:    KEK = kdf(SR(32), 1, "social__")
kit RK(32): kitId   = kdf(RK, 1, "rkitid__", 16)
            authKey = kdf(RK, 2, "rkitauth")
            KEK     = kdf(RK, 3, "rkitkek_")
            backup key  = kdf(RK, 4, "backup__")
            backup hint = kdf(RK, 5, "bkphint_", 16)
```

Password parameters: `ops = 3`, `mem = 64 MiB`. Clients refuse `ops < 3` or `mem < 64 MiB`, and
also `ops > 16`, `mem > 512 MiB` or `mem` not a multiple of 1024. The salt is exactly 16 bytes.

**`authKey`.** The client sends `authKey` (password or kit) to sign in. The server stores only
`SHA-256(authKey)`, compares in constant time, and must never accept the stored value in place of
`authKey`.

**New passwords** (and backup passwords) must have at least 10 characters and must not be only
digits, a short repeating pattern or a common word with digits and symbols around it
(`passwordWeakness`). `createPasswordUnlock` and `encryptBackup` enforce this. Signing in does
not. `generatePassphrase` offers five words of the BIP39 list (55 bits).

## 3. Envelope (`01`)

```
header     = 01 01 | kind u8 | flags u8 (0) | streamId id | deviceId id
             | epoch u32 | counter u64 | nonce[24]
ciphertext = XChaCha20-Poly1305(K_stream, nonce, pad(content), ad = header)
signature  = sig_device(label("envelope") ‖ header ‖ ciphertext)
envelope   = header ‖ ciphertext ‖ signature

content    = authorAccountId id | createdAt u64 (ms) | n u32 (≤ 4096)
             | clientId u32 × n | body bytes32
```

| kind | code | streamId | epoch | K_stream |
|---|---|---|---|---|
| update | 1 | tree id | tree epoch ≥ 1 | doc subkey |
| snapshot | 2 | tree id | tree epoch ≥ 1 | doc subkey |
| inbox | 3 | tree id | tree epoch ≥ 1 | inbox subkey |
| vault | 4 | account id | 0 | vault key |

- The `header` here **includes** the nonce.
- `counter` starts at 1 and is consecutive per (kind, stream, device).
- `body` is opaque to this package. The sync package compresses snapshots before sealing them.

`openEnvelope` checks, in order: stream and kind, signer device id, signature, replay counter,
epoch key, decryption, padding, and that `authorAccountId` is the signer's account.

**The caller must still check** (crypto-design §6): the device certificate chains to the account's
identity key and is not revoked; the signer held a sufficient role at that point in the membership
log; the epoch is acceptable for new content; and each Yjs struct belongs to a listed client id.

`openEnvelope` requires the list of kinds the channel expects and a `ReplayGuard`.

**Replay.** `ReplayGuard` keeps the highest counter per (kind, stream, signing public key). It
rejects a counter at or below it (`replay`) and a counter more than one above it (`gap`): the
reader fetches again, then warns. Snapshots need only rise, because a reader fetches only the
newest. `advanceTo` raises a counter to what a snapshot covers, or past a gap the person was warned
about. A client that re-syncs a stream from the start needs a fresh guard.

**Server side.** `@tawi/crypto/wire` parses headers and returns the exact signed bytes and the
signature, so the Worker can verify with WebCrypto Ed25519. It also exports
`signingMessage(purpose, message)` for general signatures such as membership log events. It imports
no libsodium.

## 4. Other binary formats

### Tree key wrap (`02`) and commitment

```
wrap       = sealed(02 01 | treeId id | epoch u32 | TK[32], recipient box pk)
commitment = H_TK(label("tree-key-commitment") ‖ treeId id | epoch u32)
```

A sealed box does not say who made it. `unwrapTreeKey` therefore requires the commitment, which
the caller takes from the owner-signed membership log.

### Keyring (`03`)

```
header = 03 01 | treeId id | epoch u32 (current)
plain  = count u32 | (epoch u32 | TK[32]) × count        older epochs only
keyring = header ‖ nonce ‖ AEAD(ring subkey of current epoch, plain, ad = header)
```

### User master key wrap (`04`)

```
header = 04 01 | method u8 (1 password, 2 passkey, 3 recovery kit, 4 social) | accountId id
wrap   = header ‖ nonce ‖ AEAD(KEK, UMK[32], ad = header)
```

### Key bundle (`05`)

```
header = 05 01 | accountId id | version u32 (≥ 1)
bundle = header ‖ nonce ‖ AEAD(bundle key, Ed25519 seed[32] ‖ X25519 secret[32], ad = header)
```

The version rises on every master key rotation. A device remembers the highest it has opened and
`openKeyBundle` refuses anything older (`stale`).

### Device certificate (`06`)

```
body        = 06 01 | accountId id | deviceId id | device sign pk[32] | createdAt u64 (ms)
certificate = body ‖ sig_identity(label("device-cert") ‖ body)
```

### Key wrap (`07`)

```
header = 07 01 | kind u8 | deviceId id
wrap   = header ‖ nonce ‖ AEAD(KEK, secret[32], ad = header)
```

| kind | secret | KEK |
|---|---|---|
| 1 | local key | local KEK, from the UMK |
| 2 | device Ed25519 seed | local key |

### Blob (`08`)

```
ad   = 08 01 | treeId id | blobId id
blob = 08 01 ‖ stream(blob key, file, ad)
hash = H(label("blob-hash") ‖ blob)
```

Every member can derive a blob key, so decryption does not say who wrote a blob. The editor stores
`hash` in the `MediaAsset` record (`blobHash`, and the thumbnail's own), which travels in signed
envelopes. `decryptBlob` requires it and checks it before decrypting.

### Blob key (`09`)

```
header = 09 01 | treeId id | blobId id | epoch u32
sealed = header ‖ nonce ‖ AEAD(blob-key subkey of that epoch, blob key[32], ad = header)
```

### Local record (`0a`)

```
header = 0a 01 | slot str (≤ 256 bytes)
record = header ‖ nonce ‖ AEAD(local key, data, ad = header)
```

Local records are not padded.

### Invite payload (`0b`)

```
header  = 0b 01 | inviteId id | flags u8 (bit 0: spoken code)
plain   = mode u8 (1 join, 2 view) | role u8 (1 viewer, 2 editor, 3 owner)
          | inviterAccountId id | sign pk[32] | box pk[32]
          | inviterName str (≤ 256) | treeTitleHint str (≤ 256)
          | view mode only: treeId id | epoch u32 | TK[32]
payload = header ‖ nonce ‖ AEAD(K_link, pad(plain), ad = header)
```

A view-mode payload must have the viewer role.

### Recovery share (`0c`)

```
body   = 0c 01 | accountId id | setId[16] | threshold u8 | shareCount u8 | delaySeconds u32
         | owner sign pk[32] | owner box pk[32] | trustee fingerprint[32] | share[33]
signed = body ‖ sig_identity(label("recovery-share") ‖ body)
sealed(signed, trustee box pk)      at setup
sealed(signed, request pk)          after the trustee's checks
```

`share` is 32 bytes of y-values then the x-coordinate (1–255), as produced by
`shamir-secret-sharing` over GF(2^8) with the AES polynomial. `threshold` is 3 to `shareCount`;
readers refuse anything lower. `createSocialRecovery` returns `setId` as base64url.

```
trustee proof   = what the requester sends to collect:  kdf(request secret key, 1, "reqproof")
                  the server stores SHA-256(proof)
sighting        = base64url(H(label("recovery-sighting") ‖ request pk)), kept with the time first seen
```

Trustee checks: signature under the owner keys in the record, those keys equal to the owner they
already know, their own fingerprint, the typed request words, and the delay since first sight.
Requester checks: signature, owner fingerprint equal to the identity check, same account, at least
`max(3, threshold)` distinct x-coordinates of one set, and the opened key bundle's public keys equal
to those in the record and matching the check.

### Device link (`0d`)

```
sealed(0d 01 | accountId id | requestId[16] | UMK[32], new device's pk)
```

### Backup file (`0e`)

```
header = 0e 01 | source u8
         | source 1 (recovery kit): backup hint[16]
         | source 2 (password):     salt[16] | ops u32 | mem u32
         | createdAt u64 (ms)
file   = header ‖ stream(key, data, ad = header)
```

Key: the kit's backup key, or `Argon2id(32, NFC(password), salt, ops, mem)`. The parameter limits
of §2 apply before any work is done. `inspectBackup` reads `source` and `createdAt` without a key,
so treat them as unverified until decryption succeeds. `data` is opaque; the app defines it.

## 5. Streams and padding

```
stream = secretstream header[24] ‖ chunk…
```

The plaintext is padded (`0x80`, then zeros), then split into 65,536-byte chunks; each ciphertext
chunk is 17 bytes longer. The last chunk has `TAG_FINAL`, all others `TAG_MESSAGE` and full length. Every
chunk authenticates the same `ad`. Truncated, reordered, duplicated and extended streams fail.

**Bucket padding** (envelopes, invite payloads): `sodium_pad` (ISO/IEC 7816-4) to the first of
512, 2048, 8192, 32768, 131072 bytes that is larger than the input, then multiples of 131072.

**Padmé** (blobs, backups): the **whole file**, header included, has a Padmé length, because the API
rejects other blob sizes. `padme(L)` rounds `L` up to a multiple of `2^(E − S)`, where
`E = floor(log2 L)` and `S = floor(log2 E) + 1`. The writer takes the smallest such length that
holds the data and one padding byte. Lengths that would end within 17 bytes after a full chunk
cannot be produced, so it takes the next one.

## 6. Text formats

**Recovery kit words.** BIP39 English, 24 words: RK followed by the first byte of `SHA-256(RK)`,
read as 11-bit indexes. This is BIP39's entropy encoding only; no BIP39 seed is derived. Input
ignores case, accents, digits and punctuation, and accepts any unique prefix of at least four
letters. The checksum is 8 bits, so about 1 wrong word in 256 passes it and fails at unlock.

**QR prefixes.** Every QR text names its purpose with a prefix, and every parser accepts only its
own. Parsers other than the device-link one reject `TAWI-DL1:` with `wrong-purpose`, so the app can
warn. `qrTextKind` tells them apart.

**Recovery kit QR.** `TAWI-RK1:` ‖ base32(RK) (RFC 4648, no padding, canonical).

**Identity check.** `TAWI-FP1:` ‖ base32(accountId id | identity fingerprint[32]), as a QR code or
a message, or the first 88 bits of the fingerprint as eight BIP39 words. A trustee passes it to the
person recovering. It checks keys; it does not create a `VerifiedIdentity`.

**Identity QR.** `TAWI-ID1:` ‖ base32(accountId id | sign pk[32] | box pk[32]). A person shows it
from their own profile. `verifyScannedIdentity` turns a live camera scan into a
`VerifiedIdentity`; never pass it a text that arrived any other way.

**Device link QR.** `TAWI-DL1:` ‖ base32(requestId[16] ‖ X25519 pk[32] ‖ expiresAt u64 (ms)). The
public key must reach the old device only through the camera. **Never send it to the server**:
whoever knows it can seal a master key of their own choosing to the new device. A code lives 120
seconds; the old device refuses an expired one and one that claims to live longer (allowing 60
seconds of clock difference). `sealDeviceLink` seals only a master key it has just unwrapped with a
fresh unlock key from the caller's re-authentication.

**Invite fragment.** `1.<inviteId>.<base64url(s)>`, or `1c.…` when a spoken code is needed, with
`s` 32 random bytes. It goes after `#` in the link.

```
without a code:  e = s
with a code:     salt      = BLAKE2b-128(label("invite-code-salt") ‖ s)
                 stretched = Argon2id(32, 6 digits, salt, ops 2, mem 64 MiB)
                 e         = H_s(label("invite-code") ‖ stretched)

K_link = kdf(e, 1, "invlink_")
proof  = kdf(e, 2, "invproof")       invitee posts this; server stores SHA-256(proof)
K_bind = kdf(e, 3, "invbind_")
binding = crypto_auth(label("invite-binding") ‖ inviteId id | accountId id
                      | sign pk[32] | box pk[32], K_bind)
```

## 7. Values people compare

| Value | Derivation | Strength |
|---|---|---|
| Safety code | 30 digits in six groups of five: group i = `u40(d[5i..5i+5]) mod 100000`, `d = H(label("safety-code") ‖ sign pk ‖ box pk)` | about 99 bits |
| Identity QR | both public keys in full (§6) | full |
| Identity fingerprint (32 bytes) | `H(label("identity-fingerprint") ‖ sign pk ‖ box pk)` | full |
| Recovery request words (6) | first 66 bits of `H(label("recovery-request-words") ‖ request pk)` as BIP39 indexes | 66 bits |
| Identity check words (8) | first 88 bits of the identity fingerprint as BIP39 indexes | 88 bits |
| Spoken invite code | 6 random digits | about 20 bits, on top of the link secret |

The spoken code protects against someone who intercepts the link, provided the server counts failed
proofs per invite and revokes it after 10 (a link thief then succeeds with probability at most 1 in
100,000). **It does not protect against a server that also has the link:** the server holds
`SHA-256(proof)` and can try all 10^6 codes offline in about 25 core-hours (89 ms each, measured).

## 8. Who may be sealed to

`wrapTreeKey`, `rotateTreeKey` and `createSocialRecovery` accept only a `VerifiedIdentity`. It
comes from the verified membership log, a verified invite binding (`verifyInviteBinding`) or a QR
scan (`verifyScannedIdentity`), never from the server. There is no public key directory.

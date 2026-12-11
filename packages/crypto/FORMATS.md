# @tawi/crypto formats, version 1

This file lists every byte layout and key derivation in the package. `test/vectors.json` holds a
fixed example of each, with the test secrets needed to reproduce it. A change to any layout needs a
new version byte (or a new text prefix) and new vectors.

Version 1 was revised after crypto reviews #1 and #2 (docs/architecture/crypto-reviews.md), before
any data existed in these formats. The rule above applies from the first release.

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
| SHA-256 | WebCrypto: kit checksum, invite and recovery-request proof hashes, `authKey` verifier, membership log chain |
| SHA-512 | envelope chain, cut to 32 bytes: libsodium `crypto_hash` on clients, WebCrypto in the Worker |

**Encoding.** Integers are unsigned big-endian (`u8`, `u16`, `u32`, `u64`; a `u64` must be at most
2^53 − 1). `str` is a `u16` byte length then UTF-8. `id` is a `str` of 1–64 characters from
`[0-9A-Za-z_-]`. `bytes32` is a `u32` length then the bytes. A reader rejects truncated input and
trailing bytes.

**Prefix.** Every binary format starts with `format u8, version u8`. The version is `1`. For the
formats carried in a sealed box (`02`, `0c`, `0d`, `14`), the prefix is inside the box. The form
answer (`14`) is now written as version `2`.

| format | name | format | name |
|---|---|---|---|
| `01` | envelope | `08` | blob |
| `02` | tree key wrap | `09` | blob key |
| `03` | keyring | `0a` | local record |
| `04` | user master key wrap | `0b` | invite payload |
| `05` | key bundle | `0c` | recovery share |
| `06` | device certificate | `0d` | device link |
| `07` | key wrap | `0e` | backup |
| | | `0f` | membership log entry |
| | | `10` | invite attestation |
| | | `11` | account vault |
| | | `12` | recovery approval |
| | | `13` | helper note |
| | | `14` | form answer |
| | | `15` | form link record |
| | | `16` | form photo |

**Labels and signatures.** `label(name)` is the bytes `tawi:<name>:v1` then `0x00`. A signature
always covers `label(purpose) ‖ payload`, so a signature for one purpose never verifies for
another. `sign()` accepts purposes matching `[a-z0-9-]{1,32}` except the reserved `envelope`,
`device-cert`, `membership`, `recovery-share`, `recovery-approval`, `recovery-owner-ok`,
`master-key-rotation` and `invite-redemption`.

In the layouts below, `header` means every byte before the nonce unless stated otherwise, and
`nonce ‖ ct` is the AEAD nonce then ciphertext and tag.

## 2. Key hierarchy

```
UMK (32 random bytes)
 ├─ vault key    = kdf(UMK, 1, "vault___")
 ├─ local KEK    = kdf(UMK, 2, "local___")     wraps the per-device random local key
 └─ bundle key   = kdf(UMK, 4, "bundle__")     encrypts the identity secrets

TK_e (32 random bytes per tree and epoch e ≥ 1)
DK_e (32 more random bytes: the details key, brief 29; same derivations, own keyring and wraps)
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
             | epoch u32 | counter u64 | prevHash[32] | nonce[24]
ciphertext = XChaCha20-Poly1305(K_stream, nonce, pad(content), ad = header)
signature  = sig_device(label("envelope") ‖ header ‖ ciphertext)
envelope   = header ‖ ciphertext ‖ signature
hash       = SHA-512(label("envelope-hash") ‖ envelope)[0..32]

content    = authorAccountId id | createdAt u64 (ms) | logSeq u64 | logHash[32]
             | n u32 (≤ 4096) | clientId u32 × n | stateVector bytes32 | body bytes32
```

| kind | code | streamId | epoch | K_stream |
|---|---|---|---|---|
| update | 1 | tree id | tree epoch ≥ 1 | doc subkey of TK |
| snapshot | 2 | tree id | tree epoch ≥ 1 | doc subkey of TK |
| inbox | 3 | tree id | tree epoch ≥ 1 | inbox subkey of TK |
| vault | 4 | account id | 0 | vault key |
| details-update | 5 | tree id | tree epoch ≥ 1 | doc subkey of DK |
| details-snapshot | 6 | tree id | tree epoch ≥ 1 | doc subkey of DK |
| details-inbox | 7 | tree id | tree epoch ≥ 1 | inbox subkey of DK |

- The `header` here **includes** the nonce.
- `counter` starts at 1 and is consecutive per (kind, stream, device).
- `prevHash` is the `hash` of the previous envelope of that (kind, stream, device), and 32 zero
  bytes exactly when `counter` is 1; a reader rejects any other pairing. The pair (counter, hash)
  is a **chain position**: `sealEnvelope` takes the previous one (`after`, `CHAIN_START` for the
  first) and the membership log records one as each cutoff.
- `logSeq` and `logHash` are the membership log head the author had seen (32 zero bytes for vault
  records, `NO_LOG_HEAD`). `stateVector` is the author's Yjs state vector, opaque here.
- `body` is opaque to this package. The sync package compresses snapshots before sealing them.
- `createdAt` is whatever the author's device wrote. **Never authorise on it.**

**Opening.** The package exports only `openTreeEnvelope` and `openVaultEnvelope`, so no caller can
skip a check. `openTreeEnvelope` takes the replayed membership log, the keyrings, the signer's
device certificate, the kinds the channel expects, a `ReplayGuard`, a `ClientIdRegistry`, the
client ids the body starts and, for closed epochs, `ConfirmedEnvelopes`, and applies the rules of
crypto-design §6.2 in order. It returns `accepted`, or `hold` (`epoch-ahead`, `log-behind`,
`gap`, `unconfirmed`), and throws for envelopes that must never be applied. `openVaultEnvelope`
requires a certificate under the account's own identity key.

**Replay and chain.** `ReplayGuard` keeps the newest chain position and epoch per (kind, stream,
signing public key). It rejects a counter at or below it (`replay`), a next envelope whose
`prevHash` differs (`broken-chain`) and a counter more than one above it (`gap`: the reader fetches
again, then warns). Snapshot kinds may skip counters, because a reader fetches only the newest.
`startFromSnapshot(scope)` lets the update streams of one document begin mid-chain. `skipTo` gives
up on lost envelopes after a warning. Nothing else moves the guard: no number from a snapshot or
from the server can. A client that re-syncs a stream from the start needs a fresh guard.

**Closed epochs.** `confirmClosedEnvelopes` walks each cutoff of the log back through the envelopes
it is given, following `prevHash`. An envelope of a closed epoch is applied only if it is the cutoff
itself or on such a walk.

**Client ids.** `ClientIdRegistry` records which signing key owns each Yjs client id, separately for
the main and details documents. An update claims the ids it **starts**; an id that already had
content gets no owner. Snapshots and inbox items claim nothing, and nothing is copied from a
snapshot. Envelopes are processed in the server's `seq` order.

**Server side.** `@tawi/crypto/wire` parses headers, certificates and log entries and returns the
exact signed bytes and signatures, so the Worker verifies with WebCrypto Ed25519. `mayWrite` and
`checkEnvelopePush` (including the chain), `checkVaultPush`, `checkLogAppend`, `checkRotation`,
`prunableUpdates` and `recoveryCancelled` are the server's rules, and `envelopeDigest` is the
envelope hash. The entry point imports no libsodium.

## 4. Other binary formats

### Tree key wrap (`02`) and commitment

```
scope      = 1 main | 2 details
wrap       = sealed(02 01 | scope u8 | treeId id | epoch u32 | key[32], recipient box pk)
commitment = H_key(label("tree-key-commitment") ‖ scope u8 | treeId id | epoch u32)
```

A sealed box does not say who made it. `unwrapTreeKey` therefore requires the commitment, which
the caller takes from the membership log.

### Keyring (`03`)

```
header = 03 01 | scope u8 | treeId id | epoch u32 (current)
plain  = count u32 | (epoch u32 | key[32]) × count       epochs 1 … current − 1, in order
keyring = header ‖ nonce ‖ AEAD(ring subkey of current epoch, plain, ad = header)
```

`openKeyring` requires exactly those epochs and checks every key against the log's commitment for
its epoch, so a member helping the server cannot give a newcomer false history.

### User master key wrap (`04`)

```
header = 04 01 | method u8 (1 password, 2 passkey, 3 recovery kit, 4 social) | accountId id
wrap   = header ‖ nonce ‖ AEAD(KEK, UMK[32], ad = header)
```

### Key bundle (`05`)

```
header = 05 01 | accountId id | version u32 (≥ 1)
plain  = n u8 (≥ 1) | (Ed25519 seed[32] | X25519 secret[32]) × n
         | m u8 | (sign pk[32] | box pk[32]) × m
bundle = header ‖ nonce ‖ AEAD(bundle key, plain, ad = header)
```

The first of the `n` identities is the current one; the others are replaced identities that some
tree still records, newest first. The `m` public keys belong to identities no tree records any
more. The version rises on every master key rotation. A device remembers the highest it has opened
and `openKeyBundle` refuses anything older (`stale`).

### Device certificate (`06`)

```
body        = 06 01 | accountId id | deviceId id | device sign pk[32] | createdAt u64 (ms)
certificate = body ‖ sig_identity(label("device-cert") ‖ body)
```

A device has one certificate for each identity it was certified under, and all are kept. A reader
picks the one that verifies against the identity the membership log records for the epoch.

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
header = 09 01 | scope u8 | treeId id | blobId id | epoch u32
sealed = header ‖ nonce ‖ AEAD(blob-key subkey of that scope and epoch, blob key[32], ad = header)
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
          | inviterAccountId id | sign pk[32] | box pk[32] | treeId id
          | inviterName str (≤ 256) | treeTitleHint str (≤ 256)
          | logSeq u64 | logHash[32]                  the inviter's log head
          | view mode only: epoch u32 | TK[32] | hasDetails u8 (0, 1) | DK[32] if 1
payload = header ‖ nonce ‖ AEAD(K_link, pad(plain), ad = header)
```

Both modes carry the inviter's log head, and their reader accepts only a log that still contains
it. A view-mode payload must have the viewer role. A join-mode newcomer also requires the pinned
inviter to be an editor or owner at that head, and an entry after it that adds the newcomer's own
keys. The inviter keys are the ones the tree's log records for them.

### Invite attestation (`10`)

```
body of an inbox envelope =
  10 01 | inviteId id | treeId id | accountId id | sign pk[32] | box pk[32] | role u8
```

An inviter who is not an owner posts it after checking the newcomer's binding MAC. The envelope's
signature says who vouches. It carries nothing of the link secret. The owner caps the role and the
details access at what the inviter holds and admits only with the newcomer's safety code typed in
(`admitInvitee`).

### Recovery share (`0c`)

```
body   = 0c 01 | accountId id | setId[16] | generation u32 (≥ 1) | threshold u8 | shareCount u8 | delaySeconds u32
         | owner sign pk[32] | owner box pk[32] | trustee fingerprint[32] | share[33]
signed = body ‖ sig_identity(label("recovery-share") ‖ body)
sealed(signed, trustee box pk)      at setup
sealed(signed, request pk)          after the trustee's checks
```

`share` is 32 bytes of y-values then the x-coordinate (1–255), as produced by
`shamir-secret-sharing` over GF(2^8) with the AES polynomial. `threshold` is 2 to `shareCount`, and
`shareCount` is 3 to 5 (`allowedSetShape`); readers refuse anything else. *Revised before release
(docs/architecture/trusted-recovery.md): the bytes are unchanged, the minimum threshold fell from 3
to 2 and the count is capped at 5. Nothing was ever stored in this format.* `createSocialRecovery` returns `setId` as base64url. `generation`
rises with every set the owner makes; a trustee refuses to replace the set they hold with an older
one, or with another of the same generation (`stale`).

```
trustee proof   = what the requester sends to collect:  kdf(request secret key, 1, "reqproof")
                  the server stores SHA-256(proof)
sighting        = base64url(H(label("recovery-sighting") ‖ request pk)), kept with the time first seen
```

Trustee checks: signature under the owner keys in the record, those keys equal to the owner they
already know, their own fingerprint, the typed request words, and the delay since first sight.
Requester checks: signature, owner fingerprint equal to every identity check, same account, at least
`max(3, threshold)` distinct x-coordinates of one set, and the opened key bundle's public keys equal
to those in the record and matching the check.

### Recovery approval (`12`)

```
body = 12 01 | accountId id | signerAccountId id | setId[16] | request public key[32]
sig  = sig_identity(label(purpose) ‖ body)
purpose = "recovery-approval"   signer = a trustee (signerAccountId ≠ accountId)
purpose = "recovery-owner-ok"   signer = the owner (signerAccountId = accountId)
```

A trustee signs one after checking the typed words; the server checks it with the trustee's account
key before it keeps the response. The owner signs one from a still-working phone; a trustee app that
finds it valid for the request and the set recorded in its share skips the owner's wait. The
purposes differ, so neither kind passes as the other, and the request key and set id tie each to one
request. Not stored by the app; rebuilt from the fields (`recoveryApprovalMessage`, also exported
from `@tawi/crypto/wire` for the Worker).

### Helper note (`13`)

```
note = 13 01 | inviteId id | nonce[24]
       | AEAD(link key, pad(ownerAccountId id | ownerName str | owner sign pk[32] | owner box pk[32]),
              ad = 13 01 | inviteId id)
```

Sent with a helper link (`1c.<inviteId>.<secret>`, an invite fragment with a spoken code; the
link key is `kdf(effective secret, 1, "invlink_")` as for invites, §6). It tells the helper's phone
who is asking and gives it the owner's keys from the link (the helper still types the owner's safety code before accepting a share). The helper's keys are bound to the link with the invite binding MAC (`0b` section),
and the owner's phone then asks for the helper's safety code before it seals anything (§8).

### Form answer (`14`)

```
answer = sealed(pad(14 02 | len u32 (≤ 32000) | UTF-8 JSON), link pk)
old    = sealed(pad(14 01 | from str (≤ 256)), link pk)        still opened, never written
```

What a relative with no account sends back through a form link (§6). `pad` is the bucket padding of
§5; the prefix is inside the box. Only the keeper's account holds the secret key: the phone that
made the link, and its other phones through the form link record (`15`). The JSON
is the relative's name and the family they describe, with people named by keys local to the answer;
`packages/domain/src/form-answer.ts` validates it after opening.

### Form photo (`16`)

```
photo = sealed(16 01 | picture | 80 | 00…, link pk)        the whole file is a Padmé length
hash  = BLAKE2b-256(label("form-photo-hash") ‖ photo)
```

A picture sent with a form answer, kept in R2 until the keeper decides on it. Each one is named in
the answer's JSON by its id and hash, so the server cannot swap one file for another. A reader
checks the hash before opening.

### Form link record (`15`)

```
record = 15 01 | account id | link id | nonce[24] ‖ ct
ct     = AEAD(vault key, body, ad = every byte before the nonce)
body   = link sk[32] | tree id | person id
```

Ids are a u16 length and UTF-8. The keeper's phone stores this beside the link in the server's drop
box, so that another phone of the same account can open the answers and knows which person they are
about. The server cannot read it, and the link id inside stops it showing one link's record under
another. Not padded: every part has a length the server already knows.

Example: vault key of the user master key `01`×32 for account `account-1`, link `link-1`, link sk
`07`×32, tree `tree-1`, person `person-1`, nonce `24`×24:

```
150100096163636f756e742d3100066c696e6b2d312424242424242424242424
2424242424242424242424242479d5d4cfd28d7d3e7897acf330c26e070c3848
eda40b9aa0d1fb9b1150819292da9115e72bcf4ebf01af5b9463cdfc9ed1434c
1259e510fa446ba27dfb6449dbb4b4
```

### Device link (`0d`)

```
sealed(0d 01 | accountId id | requestId[16] | UMK[32] | accountName str (≤ 256), new device's pk)

collect proof = kdf(request secret key, 1, "linkprof"); the server stores SHA-256(proof)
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

### Membership log entry (`0f`)

```
body      = 0f 01 | stream kind u8 (1 tree) | treeId id | seq u64 | prevHash[32] | type u8
            | at u64 | signer certificate bytes32 | payload
entry     = body ‖ sig_device(label("membership") ‖ body)
hash      = SHA-256(label("log-entry") ‖ entry)          the next entry's prevHash
prevHash of entry 0 = 32 zero bytes

subject     = accountId id | sign pk[32] | box pk[32]
commitments = commitment[32] | detailsCommitment[32]
grant       = role u8 (1 viewer, 2 editor, 3 owner) | details u8 (0, 1)
```

| type | name | payload |
|---|---|---|
| 1 | tree created (epoch 1) | subject, commitments |
| 2 | member added | subject, grant, epoch u32, commitments |
| 3 | role changed | accountId id, grant |
| 4 | member removed | accountId id |
| 5 | key rotated | epoch u32, commitments, n u32 (≤ 4096), (device sign pk[32] \| kind u8 \| counter u64 \| envelope hash[32]) × n |
| 6 | device revoked | accountId id, deviceId id, device sign pk[32] |
| 7 | identity changed | subject |

An entry is at most 320 KiB (`MAX_LOG_ENTRY_BYTES`, and `maxLogEntryBytes` in the API contract):
4096 cutoffs are 299,008 bytes. Replay refuses a cutoff that does not move its stream forward.

The hash is SHA-256, not BLAKE2b, so that the Worker can check the chain with WebCrypto. The
signature covers the tree id, position and previous hash, so an entry cannot be moved, reordered or
reused. `createLogEntry` accepts new keys only as a `VerifiedIdentity` (or the creator's own
`Identity`) and computes commitments from the keys themselves. The rules `replayMembershipLog`
enforces are in crypto-design §6.1. The server runs the same rules (`log-state.ts`). In the pilot
both refuse type 7, `identity changed`.

**Master key rotation request** (`signMasterKeyRotation`; not stored). Signed with the identity key
the account has before the request, purpose `master-key-rotation`. `bytes` has a `u32` length:

```
accountId id ‖ keyBundleVer u32 ‖ keyBundle bytes ‖ signPk bytes ‖ boxPk bytes ‖
deviceCertificate bytes ‖
hasPassword u8 [ kdfSalt bytes ‖ opslimit u32 ‖ memlimit u64 ‖ authKey bytes ‖ wrappedUmk bytes ] ‖
passkeys u32 { credentialId bytes ‖ wrappedUmk bytes } ‖
hasKit u8 [ kitId bytes ‖ authKey bytes ‖ wrappedUmk bytes ]
```

### Account vault (`11`)

```
vault  = 11 01 | account id (u16 length, UTF-8) | version u32 | nonce[24] ‖ ct
ct     = AEAD(vault key, bucket-padded body, ad = every byte before the nonce)
body   = tree count u16 | { tree id (u16 length, UTF-8) | head seq u32 | head hash[32]
                           | me flag u8 (0, or 1 then a person id) }…
         | open flag u8 (0, or 1 then a tree id)
```

Trees are sorted by id. `version` is the number the server holds after the write and is bound to
the ciphertext. The record holds the newest membership log head the account has verified for each
tree, which person of the tree is the account's holder, and the tree the person last had open. Heads only move forward; two different hashes at one
position are a `fork`. Padded to the §5 buckets, so a family of any size up to about 10 trees seals
to the same length.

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

**Identity check.** (the person recovering needs two that agree, from two helpers) `TAWI-FP1:` ‖ base32(accountId id | identity fingerprint[32]), as a QR code or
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
invite key pair = Ed25519 from seed kdf(e, 4, "invsign_")
redemption      = sig_invite(label("invite-redemption") ‖ inviteId id | accountId id
                             | sign pk[32] | box pk[32])
```

The invitee posts `binding` and `redemption` together. `binding` is for the inviter, who holds `s`.
`redemption` is for the tree's other owners, who take the invite public key from the inviter's
signed invite record (crypto-design §7) and never from the server. The vector is
`invites.join.redemptionSignature`.

**Form link fragment.** `1.<base64url(token)>.<base64url(link pk)>.<base64url(UTF-8 first name)>`,
after `#` in `/f`. `token` is 32 random bytes; the relative's browser posts it with the answer and the
server stores only SHA-256(token). `link pk` is the X25519 key answers are sealed to.

**Form suggestion id.** `H_k(label("form-suggestion-id") ‖ UTF-8 answer id)`, 16 bytes, with `k` the
link's secret key. The keeper's phone names the suggestion with it, so an answer collected twice is
listed once.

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

`wrapTreeKey`, `createSocialRecovery` and the log entries that bring in keys accept only a
`VerifiedIdentity`. `planRotation` is the only way to rotate tree keys: it takes the recipients and
the cutoffs from the verified log and the owner's replay guard. A `VerifiedIdentity` never comes
from the server; there is no public key directory. Its sources:

| Source | From | Counts for |
|---|---|---|
| `membership-log` | the replayed log | **that tree only** (it carries `treeId`) |
| `invite` | a verified invite binding or attestation | any tree |
| `newcomer-code` | `verifyNewcomerCode`: keys signed with an invite's key, and the newcomer's code, typed | **that tree only** |
| `qr` | a live camera scan (`verifyScannedIdentity`) | anything, including trustees |
| `safety-code` | `confirmSafetyCode`: the other person's code, typed | anything, including trustees |
| `own` | the account's new identity while it records it | inside the package only |

Trusted-relative recovery (choosing trustees, accepting a share) takes only `qr` or `safety-code`.
A phone may keep such an identity between sessions (`exportConfirmedIdentity`, sealed by the phone's
local key) and restore it (`importConfirmedIdentity`); both refuse any other source.

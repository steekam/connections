# Crypto design

Status: proposal from the architecture worker. All primitives come from libsodium (BRIEF 8). Function names are libsodium.js (`libsodium-wrappers-sumo`) names.

## Summary of decisions in this file

1. **Account-level identity keys, device-level signing keys.** Each account has one Ed25519 signing key and one X25519 encryption key, shared across the user's devices through a random **user master key (UMK)**. Each device also has its own Ed25519 key, certified by the identity key, which signs every update. This is the Bitwarden/Proton model with Matrix-style device certificates; it keeps sharing simple (wrap once per person, not per device).
2. **Two symmetric keys per tree per epoch**: the tree key, wrapped to every member, and the **details key**, wrapped only to members whose share includes living people's details (brief 29). Both are wrapped with `crypto_box_seal`. Every removal, demotion and device revocation starts a new epoch.
3. **Unlock with a passkey first, a password second.** The passkey's PRF output, or an Argon2id hash of the password, unwraps the UMK.
4. **Recovery: printed kit for everyone, trusted-relative recovery optional, device linking by QR.** Plus a structural rule: every shared tree should have two owners, so losing one account never loses the tree.
5. **Invite links default to "join" mode**: the link carries a secret in the URL fragment that authenticates both sides but no tree key; an owner approves the newcomer. A "view" mode that carries the key (Excalidraw-style) exists for short-lived read-only sharing.
6. **No public key directory.** You learn a relative's key only through an invite link, a QR scan, a compared safety code, or a shared tree's signed membership log. This removes the classic "server swaps the key" attack on a directory. The code enforces it: functions that seal a secret to someone else accept only a `VerifiedIdentity`, which only those sources can create, and one from a tree's log counts for that tree only. The only endpoints that return another account's public keys list people waiting to join, and those keys count for nothing until the invite's MAC, or the invite record with the typed safety code, proves them (§7).
7. Same-person proposals (BRIEF 9) travel as ordinary encrypted inbox items, with no identifier the server can link across the two trees (§8).
8. **Every tree is kept on the server, always.** A tree starts as a one-owner tree (`tree created` entry, both keys wrapped to the creator's own `IK_box`) and goes through the ordinary sync path, so a private family and a shared family are the same object to the server. Any one of the passkey, the password or the recovery page restores the account, and the account then fetches every tree. The server holds only what it already holds for a shared tree (§14).
9. **An account vault holds each tree's newest verified log head**, sealed with `K_vault`, so a phone recovered without an old phone can open shared trees and still refuses a forked or rolled-back log (§6.1.1).

---

## 1. Primitives

| Purpose | libsodium function | Notes |
|---|---|---|
| Password hashing | `crypto_pwhash` with `crypto_pwhash_ALG_ARGON2ID13` | **Only in the sumo build** (checked: missing from `libsodium-wrappers`). Sumo is 392 KB gzipped vs 308 KB; lazy-load it in a Worker on the unlock screen. |
| Symmetric AEAD (updates, bundles, wraps) | `crypto_aead_xchacha20poly1305_ietf_encrypt` / `_decrypt` | 24-byte random nonce from `randombytes_buf`, safe to generate randomly. |
| Streaming file encryption | `crypto_secretstream_xchacha20poly1305_init_push`, `_push`, `_init_pull`, `_pull` | 64 KB chunks; `TAG_FINAL` on the last chunk prevents truncation. |
| Public-key wrapping | `crypto_box_seal` / `crypto_box_seal_open` | Anonymous sender; authenticity comes from the signature on the membership log entry that accompanies it. |
| Signatures | `crypto_sign_keypair`, `crypto_sign_detached`, `crypto_sign_verify_detached` | Ed25519. |
| Encryption keypairs | `crypto_box_keypair`, `crypto_box_seed_keypair` | X25519. Separate from signing keys; no `ed25519_pk_to_curve25519` reuse. |
| Key derivation | `crypto_kdf_derive_from_key` (8-byte context strings), `crypto_kdf_keygen` | BLAKE2b-based. |
| Hashing, fingerprints | `crypto_generichash` | BLAKE2b-256; keyed mode for MACs over small data. |
| Short MAC | `crypto_auth` / `crypto_auth_verify` | HMAC-SHA-512-256; used for invite binding. |
| Padding | `sodium_pad` / `sodium_unpad` (`pad`/`unpad` in JS) | ISO/IEC 7816-4 padding to bucket sizes. |
| Compare | `sodium.compare` / `memcmp` | Constant time. |

Secret sharing is not in libsodium. Use `shamir-secret-sharing` 0.0.4 (Privy; small, no dependencies) over GF(256), pinned to that exact version. Crypto review #1 (note N1) read its two audits (Cure53, February 2023; Zellic, June 2023) and compared the installed source with the tag. Neither audit covers 0.0.4 exactly and both were short, so an upgrade needs a fresh comparison.

All crypto runs in a dedicated Web Worker. Keys never enter React state.

## 2. Key hierarchy

```
                       ┌─────────────── unlock methods (each wraps the UMK) ───────────────┐
 password ─Argon2id──▶ KEK_pw ─┐   passkey PRF ─▶ KEK_pk ─┐   recovery kit ─▶ KEK_rk ─┐   trustees ─Shamir─▶ KEK_sr ─┐
                               ▼                          ▼                          ▼                             ▼
                                         UMK  (32 B random, never leaves devices unwrapped)
                                          │
        ┌───────────────┬─────────────────┼────────────────────┬───────────────────────┐
        ▼               ▼                 ▼                    ▼                       ▼
  key_bundle      K_vault = kdf(UMK,    K_wrapLocal =        (identity keys,        K_profile
  AEAD(UMK, …)    1,"vault___")         kdf(UMK,2,"local___") inside key_bundle)     kdf(UMK,3,"profile_")
        │                                 │ wraps per-device K_local (IndexedDB)
        ▼
  IK_sign (Ed25519)  ──signs──▶ device certificates ──▶ DK_sign (Ed25519, one per device) ──signs──▶ envelopes, log events
  IK_box  (X25519)   ◀── crypto_box_seal(TK_e) from tree owners
                                          │
                                          ▼
                    TK_e  (32 B random per tree per epoch e)        DK_e  (details key, 32 B random per tree per epoch e)
                     │                                                └─ same subkeys, for the details document and inbox
                     ├─ K_doc   = kdf(TK_e, 1, "treedoc_")   Yjs updates and snapshots
                     ├─ K_inbox = kdf(TK_e, 2, "inbox___")   Suggestions
                     ├─ K_ref   = kdf(TK_e, 3, "sameref_")   sealing references to this tree's persons (§8)
                     └─ K_ring  = kdf(TK_e, 4, "keyring_")   encrypts the keyring {TK_1 … TK_(e-1)}
                                          │
                                          ▼
                    blob keys (32 B random per photo/document, stored inside the encrypted MediaAsset record)

 Groups: GS_g (group secret per epoch) → crypto_box_seed_keypair(kdf(GS_g, 1, "groupbox")) → group X25519 key.
         TK_e is sealed to the group key; GS_g is sealed to each group member's IK_box.
```

`kdf(k, id, ctx)` = `crypto_kdf_derive_from_key(32, id, ctx, k)`.

Why keep the keyring: new members must read history written under earlier epochs. Each epoch's keyring is encrypted under the newest key, so a member gets every older key once they hold the current one. A removed member already held the old keys; rotation protects only the future.

## 3. Account creation and unlock

### 3.1 Creating an account (on the device)
1. `UMK = crypto_kdf_keygen()`; `IK_sign = crypto_sign_keypair()`; `IK_box = crypto_box_keypair()`; `DK_sign = crypto_sign_keypair()`.
2. `key_bundle` = identity secrets encrypted under a key derived from the UMK, bound to the account id and a bundle version that starts at 1 (`sealKeyBundle`, layout in FORMATS.md).
3. `device_cert` = account id, device id, device public key and time, followed by the identity signature over them (`issueDeviceCertificate`; 162 bytes with 26-character ids). The server parses it with `@tawi/crypto/wire` (`parseDeviceCertificateFor`) and verifies the signature with the account's `signPk`.
4. Set up at least one unlock method (passkey or password) and print the recovery kit (§5).
5. Upload public keys, `key_bundle`, wrapped UMKs, device certificate. Nothing else.

### 3.2 Passkey with PRF (preferred, elder-friendly: fingerprint or face)
- Registration: `navigator.credentials.create` with `extensions: { prf: { eval: { first: prf_salt } } }`. `prf_salt` is one fixed value for the whole app (`passkeyPrfSalt()`): the output already differs for every credential, and a passkey sign-in does not know the account before the assertion, so it cannot ask the server for a per-credential salt.
- Unlock: `navigator.credentials.get` with the same salt → 32-byte PRF output `P`. `KEK_pk = kdf(P, 1, "passkey_")`. `wrapped_umk = AEAD(KEK_pk, UMK)`. The server's challenges are single use.
- The same assertion logs into the server (standard WebAuthn verification in the Worker).
- Support (2026, needs device testing before launch): Android Chrome with Google Password Manager has PRF; iOS/iPadOS 18.4+ iCloud Keychain passkeys have PRF; Windows Hello reportedly gained it in early-2026 updates (sources conflict); cross-device QR flows are unreliable. Sources are mostly secondary, so test on real devices before launch. If PRF is missing, the passkey still logs in, and the device is unlocked by device linking (§3.4) or the password.

### 3.3 Password
- `out = crypto_pwhash(64, password, salt, opslimit, memlimit, ARGON2ID13)`; `KEK_pw = out[0..32]`, `authKey = out[32..64]`.
- The client sends `authKey` at registration and at login. The server stores only `auth_verifier = SHA-256(authKey)`, with `salt`, limits and `wrapped_umk`. At login it hashes what it received and compares with `crypto.subtle.timingSafeEqual`, doing a dummy compare for unknown logins. It never accepts the stored value in place of `authKey` (WP-08 tests this), so a leaked database is not enough to sign in.
- The server validates parameters at registration: salt exactly 16 bytes, `opslimit` 3–16, `memlimit` 64–512 MiB and a multiple of 1024. The API contract enforces the same bounds.
- For an unknown login, the server returns stable fake parameters of the same shape (a 16-byte salt from `HMAC(pepper, login_hash)` and the current limits) so attackers cannot test which emails have accounts.
- **Failed logins are counted per account**, as well as per client address.
- **New passwords** must pass `passwordWeakness` (at least 10 characters; not only digits, a repeating pattern or a common word). `createPasswordUnlock` and password backups enforce it. The app offers a five-word passphrase (`generatePassphrase`) and keeps passkey-only as the default.
- Parameters: `opslimit = 3`, `memlimit = 64 MiB`. Measured 118 ms in WASM on an M-series Mac; expect roughly 0.6–1.5 s on a mid-range Android phone. 256 MiB (`MODERATE`) took 548 ms on the Mac and risks tab crashes on 3–4 GB iPhones. Store the limits per account so they can be raised later.
- **OPAQUE is deferred** (recorded after crypto review #1; the roadmap asked for it in WP-08). WP-08 ships the `authKey` scheme above. OPAQUE (aPAKE) removes `authKey` from the wire and blocks precomputation; revisit once a vetted WASM library exists.
- **Argon2id is not yet measured on a low-end phone.** Benchmark a 2 GB Android phone and an older iPhone before the first real account (WP-08): the client floor equals the default, so lowering it later needs new clients everywhere. Run Argon2id in a short-lived worker, because WASM memory does not shrink.

**Sign-in and device registration.** A password, passkey or kit sign-in cannot name a registered device: a new phone has none until it opens the key bundle and certifies a key. So every sign-in returns an **enrolment session** (at most 10 minutes), the key bundle and the wrapped UMK. The enrolment session can do one thing: register one device (`devices.enrol`), which returns the full session. Registering an existing device id with the same key is allowed; a revoked device id or key is refused.

### 3.4 Linking a new device by QR (no password typed)
1. New device: `eph = crypto_box_keypair()`; shows a QR with `{requestId, eph.pk, expiresAt}`, valid for two minutes.
2. Old, unlocked device, **from Settings → Add a new phone**, scans it with the live camera (so the key is authentic), warns "This gives that phone your whole account", **asks for the passkey or password again**, then posts the sealed box (account id, request id, UMK, account name) through the server, and shows the account's safety code.
3. New device opens it and the key bundle (`openDeviceLink`), and **before using either asks "Is this you?"** with the account name and safety code, to be compared with the old phone (review 2, F14: someone who photographed the code can answer first with an account of their own, and the user would then type family data into it). Only `confirm()` hands out the keys.
4. It then creates its `DK_sign`, certifies it under **every identity still in use** (the current one and each in the bundle's `previous`, or its pushes are `uncertified` in a tree that records an old one) and registers it.

The server relays only ciphertext; it cannot substitute `eph.pk` because the old device read it from the screen.

**Shared trees on the new phone.** The sealed link also carries, for the shared family the old phone holds (at most 8), the tree id, the newest membership log head the old phone has verified (`LinkedTree`, appended to the `deviceLink` plaintext only when there is one, so earlier links still open), and the person the phone's holder is. No tree key travels: the server already holds the tree and details keys wrapped to the account's `IK_box`, which the link delivers, and the keyrings sealed under them. The new phone fetches the log, certificates and wraps, stores the log with a `known` anchor at the handed-over head, and replays it (`createMembershipSource`): a log that does not hold that head is refused as a `fork` before anything is shown. So the server still cannot make a phone believe a log of its own, and a phone linked from a phone with no shared family gets nothing and offers a backup as before. A phone that signs in by password, passkey or recovery page has no old phone to hand it a head, so it does not open shared trees: it needs the link.

**The attack that needs no server (crypto review H6)** is persuading someone to scan the attacker's code. The code in `device-link.ts` enforces the short life, rejects the code everywhere else (`wrong-purpose`) and cannot seal without a fresh unlock key. The app must also keep the rules in `docs/product/workflows.md` §11: its own screen only, live camera only, plain warning, notice to every device and the email, and a button that removes the new device. Removing it rotates the master and identity keys, because it had them.

### 3.5 App lock
After 5 minutes in the background, the app **terminates the crypto Worker** and starts a new one at unlock. Wiping keys from memory (`memzero`, `dispose()`) is best effort in JS, and libsodium.js keeps copies we cannot reach, so only ending the Worker clears them. The one state we can reach, the 52-byte secretstream state, is wiped and freed after every stream. Unlock again by passkey (biometric) or password. `K_local` (random per device) is stored wrapped twice: by `K_wrapLocal` and by a non-extractable WebCrypto AES-GCM key, so stolen IndexedDB files alone are useless.

## 4. Sharing a tree

1. **Learning a key.** Owners learn a person's `IK_sign`/`IK_box` only from (a) a redeemed invite whose binding MAC verifies (§7), (b) a QR scan in person, (c) a verified membership log, or (d) the server, but only if an owner's invite record vouches for them and they give the safety code the newcomer reads out (§7). Never from `/members` or any other server list alone. Each profile shows a **safety code**: 30 digits in six groups of five (about 99 bits), derived from `crypto_generichash(IK_sign.pk ‖ IK_box.pk)`, for comparison at a family gathering. The same screen shows the **identity QR**, which carries both public keys in full; scanning it is the stronger check. The review found the earlier 12-digit code (about 40 bits) cheap to forge.
2. **Adding.** The owner appends a signed `member added` entry (account, both public keys, role, details access, epoch, key commitments) to the membership log, and uploads `crypto_box_seal(TK_e, recipient.IK_box.pk)`, plus the details key for those with details access. Entry and wraps go in one request. The server records the role for enforcement.
3. **Reading.** Member replays the log with an anchor (§6.1), fetches the wraps, checks each key against the log's commitment, opens the keyring (each older key checked too), then decrypts snapshot and updates.

## 5. Recovery

| Option | Who it suits | Strength | Weakness |
|---|---|---|---|
| **Printed recovery kit**: 32-byte secret as QR + 24 words; derives `KEK_rk`, a lookup id and an auth key | Everyone; keepers | Offline, no third party, works when all devices are lost | Paper is lost or found; elders may not keep it safe |
| **Trusted relatives** (Shamir, 3 of 5 by default, never fewer than 3): a separate 32-byte secret split into owner-signed shares, each sealed to a trustee's `IK_box` | Elders | No paper; uses family trust that already exists | Colluding relatives can take over (threat model); needs trustees to respond; reveals trust graph to server |
| **Synced passkey** (iCloud Keychain, Google Password Manager) | Anyone with one phone ecosystem | Zero effort; survives phone loss inside the ecosystem | Tied to Apple/Google account; PRF gaps |
| **Device linking** (§3.4) | Anyone with a second device | Simple | Needs a surviving device |
| **Co-owner re-invite** (data recovery, not account recovery) | Every shared tree | The tree survives even if its keeper's account is lost forever | The keeper starts a new account and is re-added |

**Trusted-relative recovery** (`social-recovery.ts`; rewritten after crypto review #1, findings H1, H2 and L4).

The server is not trusted here either. It knows the request's public key and a sealed box does not say who made it, so without the checks below it could invent a whole recovery with keys of its own.

1. **Setup.** `SR` = 32 random bytes; `KEK_sr = kdf(SR, 1, "social__")`; `wrapped_umk_sr = AEAD(KEK_sr, UMK)`; `shares = split(SR, n, t)`. For each trustee the owner builds a record (account id, set id, **generation**, threshold, count, delay, the owner's two public keys, the trustee's fingerprint, the share), **signs it with the identity key** and seals record and signature to the trustee's box key. Trustees must be **confirmed in person or by safety code** (a `qr` or `safety-code` identity; one taken from a tree is refused, review 2 F6), distinct, and not the owner. `t ≥ 3`; default 3 of 5, delay 72 hours. The generation is one more than the last set's.
2. **Accepting.** The trustee's app checks the signature against an identity of the owner it has confirmed the same way, and the trustee fingerprint against its own, then keeps set id, generation, threshold, delay and owner fingerprint in the vault (`acceptRecoveryShare`). It never replaces what it holds with an older generation (F10).
3. **Request.** The new device creates an ephemeral key pair and a request. It shows six words derived from the request key (66 bits). The server notifies trustees and every existing device and the account email.
4. **The trustee's side.** The app notes when it **first saw** the request (`observeRecoveryRequest`) and starts the owner's delay on its own clock. The trustee calls or meets the person and **types or picks the words they hear**; the app never prefills them and has no "they match" button. `resealShareForRequest` refuses on a mismatch or before the delay has passed.
5. **Identity check.** The trustee gives the requester the owner's fingerprint over a channel the server does not control: the QR code or text from `recoveryIdentityCheck` shown in person or sent by WhatsApp or SMS, or its eight words (88 bits) read aloud.
6. **Release.** The server returns the responses only after `t` trustees answered, the delay passed and the request was not cancelled. **Cancel rule** (review 2, F10): any device of the account cancels alone; trustees need **two** distinct cancellations (`recoveryCancelled`), so that one faulty, coerced or impersonated trustee cannot block recovery. A trustee who doubts a request also simply does not answer it.
7. **Combining** (`combineRecoveryShares`). The requester supplies **at least two identity checks, from two helpers, that agree** (review 2, F3): the server knows the request key, so with one check a single lying helper, or one spoofed WhatsApp or SMS message, plus the server could forge the whole recovery. The code cannot tell that two checks came from two people, so the screen asks the person to call a second helper. Only records signed by an identity that matches every check count; the threshold is the signed one and never below 3, whatever arrives; a bad share is reported and skipped. The app unwraps the UMK, opens the key bundle itself and returns keys only if the bundle's public keys are the ones signed in the records. **If the person's old trees do not appear after recovery, the app tells them to stop** and type nothing in: an account that is not theirs looks empty.
8. **Afterwards.** Rotate the master key and **replace the identity keys** (§9.1, reason `after-recovery`), create a new `SR`, set and shares, and delete the old wrap. The same applies after any removal of a trustee.

What remains: two false checks that agree (two lying helpers, or an attacker who fakes both conversations) plus the server can still forge a recovery. And `t` trustees acting together can take over the account whenever they like, with or without the app, if they also hold the server's ciphertext. An old set stays usable with a copy of its old wrap and old bundle until the identity keys are replaced.

A recovered account also gets its trees back. Every tree, shared or not, is on the server as ciphertext, so the recovery page, the password or a synced passkey each restores the account and then every family, with no backup file (§6.1.1). The manual backup file stays as an extra copy.

**Recommendation.** Passkey as the everyday unlock; printed kit mandatory before a user becomes owner of a shared tree; trusted-relative recovery offered to elders (3 of 5, 72-hour delay); device linking always available; the app nags every tree until it has two owners.

## 6. Roles, signing and the membership log

Rewritten after crypto review #1 (H4, H5, M6, M10). The code is `membership.ts`, `acceptance.ts` and `log-wire.ts`; the byte layout is in `packages/crypto/FORMATS.md`.

- The **server enforces** writes (§6.3) and **clients enforce again** (§6.2). The server's tables are a first line only; clients decide from signed data.
- Limit: the CRDT cannot restrict an editor to "only their branch". Roles are tree-wide. Viewers propose through the inbox.

### 6.1 The membership log

An append-only chain per tree. Each entry carries the tree id, its sequence number, the hash of the previous entry and the signer's device certificate, and is signed by that device. Types: tree created, member added, role changed, member removed, key rotated, device revoked, identity changed. `tree created`, `member added` and `key rotated` carry the commitments of both keys.

**Rules every replay enforces** (`replayMembershipLog`). They live in one pure state machine (`log-state.ts`) that the server runs too, over a whole request before storing any of it (review 3, M3):

1. Entry 0 is `tree created`, signed by a device certified by the creator's identity; there is no other.
2. Sequence numbers are consecutive, each `prevHash` matches, every entry names this tree.
3. Every later entry is signed by a device of a **current owner**, with a certificate under the identity the log records for that account, and the device is not revoked.
4. **Every removal, demotion (a lower role or losing details access), device revocation and identity change needs a key rotation.** Until the `key rotated` entry arrives only more such changes may follow, and a log that ends before it is rejected as incomplete.
5. An owner cannot remove or demote themselves (another owner does), so a tree never loses its last owner. A device cannot revoke itself. Owners always have details access.
6. `member added` repeats the current epoch's commitments; epochs rise by one.
7. **Pilot (brief 32): `identity changed` is refused.** To give a member new keys, an owner removes them (with its rotation) and invites them again; the invite's binding MAC authenticates the new keys at any distance. The code and tests for in-place change stay, behind `LogRules.identityChange`, which only tests turn on.

**Rotation.** `key rotated` lists, for every stream (device and envelope kind) that wrote in the epoch being closed, the **last envelope accepted: its counter and its hash** (the cutoffs). `planRotation` is the only way to build one (review 2, F1 and F15). It takes the verified log, the changes, the owner's current keyrings and the owner's replay guard, and returns the log entries, both new keyrings and the wraps: the recipients are the members as they will be after the changes, and the cutoffs are where the guard's streams stand. Before calling it the owner syncs to the server's head, opens everything (own envelopes included) and resolves every hold. Replay refuses a cutoff that does not move its stream forward.

**Who a log is believed for.** A server can write a perfectly formed log of its own, so a replay needs an anchor and fails with `fork` without it:

| Reader | Anchor |
|---|---|
| Creator | entry 0 must be their own (account, and an identity of theirs); being listed as an owner proves nothing. After the first read the anchor also carries the vault's head, so an older prefix is refused |
| Anyone who has read before | the head (sequence and hash) kept in the vault must still be in the log; the log may only grow |
| Newcomer by join invite | the log holds the head in the invite payload; the pinned inviter was an editor or owner at that head; an entry **after** it adds the newcomer's own keys. Only owners can add, and the head fixes all earlier history |
| View-link reader | the head sealed in the link's payload must be in the log (`me` is null: they have no account). Matching the tree key's commitment would not do: commitments are public, so a server can copy them |

A second device or a recovered account gets the head from the vault. The vault therefore records each tree's head.

An identity learned from a log is as trustworthy as that tree's owners: they decide who is a member and with which keys. So (review 2, F6):

- It carries the tree id, and `wrapTreeKey` and the log entries of another tree refuse it. Taking someone from one family into another needs their QR code, their safety code typed in, or an invite.
- Every replay is told who is reading (`me`: the account and every identity it has had). A log that **now** records other keys for the reader fails with `mismatch`, and a `created-by-me` log whose entry 0 holds other keys fails with `fork`. An earlier wrong entry that was put right does not lock the reader out (review 3, M2): `view.foreignKeyRecords()` names who recorded it, `view.isNotMine` and the verdict's `notMine` mark what was written under the reader's account with someone else's key. **The app warns loudly and never shows that writing as the reader's own.**
- `view.identityChanges(since)` lists every change of anyone's keys, including by removal and re-adding. **The app tells every member and asks them to compare safety codes with that person again.** Nothing in the log proves that an owner scanned a QR code.

### 6.1.1 The account vault

The server keeps one sealed record per account (`account_vaults`: version and ciphertext). `K_vault = kdf(UMK, "vault___")` seals it with XChaCha20-Poly1305; the associated data is the format byte, the account id and the version, so the server cannot present a record under another account or another number. The plaintext is padded to a bucket and holds, per tree, the newest log head this account has verified (sequence and hash), which person is the account's own (`me`), and which tree the person had open. Code: `packages/crypto/src/account-vault.ts`, format `11` in `FORMATS.md`.

- **Updates.** A phone writes with compare-and-set: the server accepts `expectedVersion = n` only while it holds version `n`, and answers `Conflict` otherwise. The phone then reads, merges (heads only move forward) and writes again, at most five times. It writes after the first upload, after every newer head it verifies (debounced 1.5 s), and when `me` changes.
- **Reading.** A phone that signed in by password, passkey or recovery page opens the vault, takes each tree's head as the anchor `known` (or `created-by-me` for a tree the account created, so entry 0 must still be its own) and replays the server's log against it. A log that lacks the head fails with `fork`; two heads at one position with different hashes also fail with `fork` (`withTreeHead`).
- **Rollback.** The server can hand back an older sealed record. The phone keeps the highest version it has seen (`vaultVersion` in the device record) and refuses a lower one. A phone with no memory of an earlier version (a brand-new phone) cannot tell an old record from a current one; it is then only as safe as an invite-less newcomer who trusts the server once. An older vault only weakens the anchor to an older head, which a later write repairs. It never lets the server forge a log, because the head still has to be in a log signed by the tree's owners.
- **Not in the vault.** Keys. Each tree's keys come from the `tree_key_wraps` sealed to `IK_box`, which the account recovers from its key bundle.
- **One tree open per phone.** The app opens one family at a time (`device.treeId`); the vault names the one the person last had open, and the others stay on the server until a later screen lets the person switch.

### 6.2 What a client applies

All of it is in `openTreeEnvelope`; every decision depends only on signed data, so clients that hold the same log and envelopes agree. In order:

1. The envelope's stream is this tree and its kind is one this channel expects.
2. An epoch newer than the log's is **held** until the log catches up.
3. One of the signer's device certificates verifies against the identity the log records for that account **in that epoch**, and its device id is the header's. A device keeps a certificate for every identity it was certified under, so old envelopes stay readable after an identity is replaced (review 2, F4). Any member can certify another's device under their own name, so when several accounts certify the signing key, the author inside the ciphertext picks which, and that account's rights apply; the order of certificates never matters (review 3, M1).
4. The account's rights in that epoch allow the kind: owners and editors write updates and snapshots; any member writes inbox items; details kinds need details access. Within an epoch the most the account held counts, because every reduction starts a new epoch.
5. The device was not revoked before that epoch.
6. Nothing sealed in an epoch may reuse a counter that an earlier rotation closed, and the envelope right after a cutoff must chain to it.
7. An envelope of a **closed epoch** counts only if it is at or below the cutoff recorded for that device and kind **and on the chain that ends at the cutoff's hash**. A reader holds it (`unconfirmed`) until it has the later envelopes up to the cutoff (`confirmClosedEnvelopes`). A removed member therefore can neither backdate nor rewrite: they still hold the old key and their device key, but a different envelope leads to a different hash.
8. Signature, decryption, padding, and the author is the signer's account.
9. The log head in the body: one the reader has not reached is **held** (`log-behind`); one that differs from the reader's log is a **fork** (warn). The error names the author (`CryptoError.accountId`), because any member, a viewer through the inbox too, can claim a head that never existed. A signed envelope of a known epoch that will not decrypt (also named) is treated as a possible fork: a real fork after a rotation leaves the two sides with different keys (review 2, F13).
10. Counters are consecutive per (kind, device), and each envelope carries the hash of the one before. A gap is **held**: fetch again, then warn. A `prevHash` that differs from what the reader holds is `broken-chain`.
11. The Yjs client ids it lists belong to no other device (§6.4).

Further rules the sync package keeps:

- Never authorise on `createdAt`.
- After every rotation, check `ReplayGuard.conflicts(view)`. It reports streams where this client accepted something the rotation did not record: the author wrote two histories, or the rotation left the stream out or cut it short (review 3, H1). **Warn and keep what the device holds**; only then rebuild from the server with a fresh guard. A `broken-chain` is treated the same way.
- A closed-epoch envelope refused with `unauthorised` names its author (`CryptoError.accountId`). If that person is still a member (`view.member`), warn; never skip it silently.
- `openTreeEnvelope` can throw after the guard has advanced (a client-id refusal): persist the `ReplayGuard` then too, and show the owner the refusal naming the editor (review 3, L3).
- After applying, every Yjs struct of an update must carry a client id the envelope listed (this needs Yjs, so it is WP-06's check). Delete sets may refer to anyone's items and are attributed to the signer.
- Inbox items: the sync package records the signer's account with each item but does not read the body. `foldInbox` in `@tawi/domain` ignores an item that does not decode or whose `proposedBy` or `by` is not that account, counts reviews only from editors and owners, and lets only the proposer withdraw.
- Give `openTreeEnvelope` the ids each update starts (`startingClientIds`): ids whose structs begin at clock 0 in the update and about which the document held nothing. Use a fresh Yjs client id for every session.
- Persist the `ReplayGuard`, the `ClientIdRegistry` and the log head, and the chain position of every stream this device writes.

### 6.3 What the sync server checks

Per push (`checkEnvelopePush`, after verifying the signature with the device key on file): no rotation is running or holds the pusher; the header's device is the session's device; the stream is this object's tree; the device is not revoked; **the device has a certificate under the identity the log records for the account** (otherwise every reader would refuse the envelope and the stream would jam); the role and details access allow the kind; the epoch is **current**; the counter is the previous one **plus one** and `prevHash` is the previous envelope's hash, for that (kind, device).

Per log append (`checkLogAppend`): every rule of §6.1, over all the entries of the request; the signatures it returns verify with the device key, and the certificate with the identity **the log records** for the signer (review 2, F4), not the account's current one. A rotation (entries, wraps, keyrings) is applied by the tree's Durable Object, in the sequence of `data-schema.md` §2.4.1: the people it takes something from are held first, no push is accepted between the check of the cutoffs and the new epoch (review 2, F7), no stream is left out unnamed, and nothing is deleted (review 3, H1 and L4). The WebSocket route requires an exact `Origin` (a WebSocket cannot send the custom header, and `SameSite=Strict` still lets a sibling subdomain connect).

### 6.4 Snapshots, client ids and withholding

- **Attribution is authentic only for what arrived in a signed update.** A snapshot contains everyone's structs and is signed only by whoever made it, so it can put words under another member's client id. Prefer snapshots made by owners (`openTreeEnvelope` returns the signer's role) and label history that comes from a snapshot as unverified.
- **A snapshot never feeds the acceptance state** (review 2, F2). Replay positions and client-id owners come only from envelopes the reader verified and from the log's cutoffs. A client that starts from a snapshot calls `ReplayGuard.startFromSnapshot`, takes each update stream from the first envelope the server sends, and from there requires the chain. Nothing a snapshot says can therefore make a reader refuse anyone's envelope.
- **Client-id ownership**: the update that starts an id owns it. A reader who started from a snapshot owns no id from before it, so on those ids it cannot catch a current editor writing under another's id, which older readers refuse. We accept that: it takes a current editor, and a fresh client id per session keeps the window small.
- **A device's own envelopes claim its client ids.** The first share uploads the whole document, written under client ids from earlier sessions, in one envelope. Receivers claim those ids for the sender (they start at clock 0 and the receiver held nothing). The sender already holds them and never saw them start, so when its own envelope comes back it claims the ids the envelope lists, if nobody owns them. Without this the sender refused its own upload as "written under another phone's id", once per document. An id owned by another device is still refused.
- **Only an owner's snapshot lets updates be pruned** (data-schema §2.6). Nothing is pruned in the pilot.
- **Against withholding**, every envelope body carries the log head the author saw and a Yjs state vector, and each stream is numbered and chained. Clients can detect a hidden log entry, a missing envelope in the middle of a stream and a stale document. **A server that shows one member nothing new at all stays undetectable.**
- The log head lives **only** in the signed envelope body. The earlier `meta.logHead` field is dropped: any editor could write it.

### 6.5 Restricted fields of living people (brief 29)

Screen rules cannot hide a field from someone who holds the key. So each tree has two documents: the **main** document under `TK`, and the **details** document under `DK`, which holds living people's exact dates, places, contacts and private notes, and hidden people altogether (layout in `data-schema.md` §2.2).

- Every epoch has both keys; every rotation replaces both. Withdrawing someone's details access is a demotion: rotate. Granting it needs no rotation: append `role changed` and wrap the current details key (its keyring gives the older ones).
- A view link carries the details key only if the share includes living people's details.
- What a person already synced stays with them, including anything that was in the main document before it was marked private. Marking a person hidden or living after their details were in the main document needs a new snapshot without them, and old readers keep what they had.
- Who has the details key can copy what it protects. This is about who the app gives it to, not about stopping a relative who may read it from repeating it.

## 7. Invite links

Link: `https://<app>/j#<inviteId>.<s>` where `s = randombytes_buf(32)` (base64url). Browsers never send the fragment to the server, and messaging-app link previews fetch the URL without it.

Derived: `K_link = kdf(s, 1, "invlink_")`, `proof = kdf(s, 2, "invproof")`, `K_bind = kdf(s, 3, "invbind_")`, and the invite's signing seed `kdf(s, 4, "invsign_")`. Server stores `proof_hash = generichash(proof)`, never `s`. The inviter keeps `s` in their vault.

**Join mode (default).**
1. `sealed_payload = AEAD(K_link, {inviter accountId, IK_sign.pk, IK_box.pk, display name, tree title hint, role})`.
2. The invitee opens the link, sees "Wanjiru invited you to the Kamau family tree", and signs in or creates an account (a passkey in two taps).
3. The invitee posts `{proof, accountId, binding_mac = crypto_auth(inviteId ‖ IK_sign.pk ‖ IK_box.pk, K_bind)}`. The server checks `proof`, uses, expiry, and records a pending redemption. **The server counts failed proofs per invite and revokes the invite after 10**, as well as limiting per client address.
4. The inviter's device checks `binding_mac` with its copy of `s` (`verifyInviteBinding`, which returns the only form of the newcomer that `wrapTreeKey` accepts). A server that swapped the invitee's keys cannot forge this MAC. The inviter sees the newcomer's name and safety code and taps Approve (or Decline). Approval adds the member (§4). At approval the inviter takes the role and the tree from **their own vault record**, not from the server's invite row, so the vault keeps the fragment, the spoken code, the role and the tree id.
5. **Another owner can approve instead**, so that a newcomer does not wait for the inviter's phone. Their phone has no `s` and cannot check `binding_mac`, and gets the waiting list from the server (`GET /trees/:id/newcomers`, owners only), which it does not believe. Two things replace `s`:
   - **The invite record.** Before the inviter's phone shows the link, it posts `{type: 'invite', inviteId, role, name, expiresAt, publicKey}` to the tree's `details-inbox` and waits up to 10 seconds for the server to have it. If it cannot, the link is shown anyway: the record goes out later, and until then only the inviter's phone can approve. `publicKey` is the public half of an Ed25519 pair derived from the link: `seed = kdf(s, 4, "invsign_")`. When the invite is cancelled, declined or used, the phone that did so posts `{type: 'invite-closed', inviteId}`.
   - **The newcomer's signature.** With the redemption the newcomer also posts `redemption`, a signature with that key over the invite id, their account id and both their public keys (FORMATS.md §6). The server stores it and returns it in the waiting list.

   The other owner's phone offers "Let them in" only if an invite record (`inviteOf` in `apps/app/src/sharing/invite-record.ts`): was signed by someone who is an owner in the log **now**, by a device that is not revoked, under the identity the log gives them now (so a record made on a stolen phone dies when that owner is removed and invited again); names this invite and the role the server says; has not expired; has no `invite-closed` from an owner, wherever in the inbox that stands; and carries the key that verifies the newcomer's signature. The phone checks again when the owner taps the button. Anyone else who waits is shown without a name, role or button. The role and the name come from the record.

   The owner still **types** the safety code the newcomer reads out (`verifyNewcomerCode`), because someone else may have used the link. The app never shows this owner the code it expects, because a code on screen gets confirmed without listening.

   An invite made before records existed, or redeemed by an app too old to sign, can be approved only on the inviter's phone. `memberNames` in the tree is not used for any of this: any editor can write it.

Someone who intercepts or is forwarded the link gets only a pending request that an owner must approve. Default: single use, 7-day expiry, approval required. A spoken code does not protect against a server that also has the link (FORMATS.md §7).

**Handling the link (WP-14).** Browsers keep fragments in history and history sync. Read the fragment, call `history.replaceState` at once, keep it encrypted through sign-up, and never put it in a redirect, log or error report. `inviterName` and `treeTitleHint` are untrusted text from whoever made the link. A view-link holder keeps the tree key after the link expires, so revoking a view link rotates the key.

**Who can invite in join mode** (brief 30 and 31). Owners and editors; only an owner admits.

- The payload carries the inviter's log head, which is the newcomer's anchor (§6.1).
- An owner who invited checks the binding MAC and appends `member added`.
- An editor checks the binding MAC (only they hold `s`) and posts a signed inbox item with the newcomer's account and keys (`createInviteAttestation`; never the link secret, which every member could read there). An owner sees who vouches, types the safety code the newcomer reads out, and appends `member added` with **no more role or details access than the editor holds** (`admitInvitee`).
- When a member is removed or demoted, the server revokes their pending invites (F12).
- A newcomer trusts whoever invited them to name the right tree: a dishonest inviter can always show them a tree of the inviter's own.

**View mode (opt-in, read-only).** `sealed_payload` also contains the log head, `TK_e` (and `DK_e` only if the share includes living people's details), so the link alone opens the tree in the browser without an account, as in Excalidraw's shared links. Anyone with the link can read until it expires or is revoked; revocation stops the server serving ciphertext, and if the link was ever opened by the wrong person the owner rotates the epoch. Default expiry 24 hours. Show a clear warning.

## 7.1 Form links ("Ask for their side")

A keeper asks a relative who has no account about one person's side of the family. Byte layouts are in `packages/crypto/FORMATS.md`: form answer (`14`) and form link record (`15`) in §4, the fragment and suggestion id in §6.

Link: `https://<app>/f#1.<token>.<link pk>.<first name>`, each part after `1` in base64url. The keeper's phone makes two random 32-byte values: `token`, and the secret half of a new X25519 keypair (`link pk` is the public half). The browser never sends the fragment to the server.

| Value | Who holds it | What it allows |
|---|---|---|
| `token` | Anyone with the link. The server stores `SHA-256(token)` and sees the token itself when an answer is posted | Leaving an answer |
| `link pk` | Anyone with the link. Never sent to the server | Sealing an answer |
| First name | Anyone with the link. Never sent to the server | The page can say who it asks about |
| Link secret key | The keeper's phones | Opening answers, naming their suggestions |

1. The keeper's phone uploads `SHA-256(token)`, the tree id and a **link record**: `AEAD(K_vault, link sk ‖ tree id ‖ person id)`, with the account id and link id as additional data. Another phone of the same account can then collect. The server cannot read the record, or show it under another link.
2. The relative's browser seals the answer, `crypto_box_seal(pad(answer), link pk)`, and posts it with the token. The server stores the sealed bytes.
3. The keeper's phone fetches and opens it, validates it (`suggestionFromAnswer`), and posts it as a `'form'` suggestion to the `details-inbox`, signed like any other inbox item. The suggestion id is a keyed hash of the answer id under the link secret key, so collecting twice lists it once and the server cannot compute it. The phone deletes the server's copy once it sees the suggestion in its stored inbox, or, if photos came with the answer, once the suggestion has been decided on.

**Photos.** An answer may come with up to 3. The relative's browser seals each to `link pk` (form photo, `16`) and uploads it before the answer, which names it by id and hash, so the server cannot swap one. The keeper's phone checks that what it opens is a 640-pixel square JPEG or WebP, from its header and before decoding it, then redraws it: no byte of the file itself enters the family. An accepted photo is encrypted and uploaded like any other, and joins the tree in the same change as the people. Only the account that made the link can open the photos, so if another keeper decides on the answer they are lost.

The link is a bearer secret. Whoever has it can leave answers under any name until it expires (14 days) or is cancelled; the server holds at most 5 waiting answers per link. A link holder cannot read anyone's answer or anything in the tree. A sealed box does not say who made it, so an answer is only a claim: it may only add people, marriages and parent links, and nothing enters the tree until an owner or editor accepts it.

## 8. Same-person proposals between trees (BRIEF 9)

Goal: tree A and tree B each receive a proposal; the server must not learn that the two proposals concern the same person or each other.

1. The proposer (a member of both trees) confirms a match. The `SameAsProposal` is stored in their **vault** (encrypted with `K_vault`); the link is now private and used only by their own discovery.
2. For each side X ∈ {A, B} with other side Y, the client builds an inbox item:
   - `localPersonId` (a person in X),
   - `sealedRemoteRef = epoch_Y ‖ nonce ‖ AEAD(K_ref(TK_Y, epoch_Y), CBOR{treeId_Y, personId_Y}, ad = "sameas-v1" ‖ treeId_X)`,
   - `disclosure.toX` (the summary the proposer approved),
   - a fresh random `suggestionId` per side.
   It encrypts the item under `K_inbox(X)`, pads it to the common bucket, signs it with the device key, and queues it.
3. **Unlinkability:** the two items share no plaintext identifier, nonce or size. The client posts each side at an independent random time within 24 hours (`postAfter` in the vault), mixed with the user's other traffic. The server sees "account U posted an inbox item to A" and, hours later, "to B". It already knows U is in both trees, and inbox posts are common (viewer corrections, imports), so it learns little. Residual leak, accepted: if U is the only shared member and inbox traffic is rare, timing over many proposals could hint at a link.
4. An editor of X approves: their client writes a `SameAsLink` into X's document, copying `sealedRemoteRef` unchanged, and posts a `review` item. Members of X who cannot read Y see "linked to someone in another family's tree" and the disclosure summary; members who can read Y open the ref with `K_ref(TK_Y)` from their keyring.
5. The proposer's vault learns each side's outcome by reading the inbox of each tree (they are a member), and updates `sides`.

## 9. Revocation and key rotation

Removing a member, demoting one, or revoking a lost device:

1. Owner's client syncs to the server's head, then calls `planRotation`: new `TK_(e+1)` and `DK_(e+1)`, sealed to every remaining member who should have them; both keyrings; the change (`member removed`, `role changed` or `device revoked`) and `key rotated` with the new commitments and the cutoffs.
2. The tree's Durable Object applies it (data-schema §2.4.1): one D1 batch with compare-and-set on the log position and `trees.current_epoch` (two owners rotating at once: the second retries), the removed member's wraps deleted, their sockets dropped, pushes at epoch `e` rejected.
3. Owner writes fresh snapshots under `e+1`, of the main and the details document.

A member who leaves on their own loses server access at once; an owner appends the removal and rotation when next online. Removing two people is two log entries before one rotation, in one request.

What the removed person keeps: everything they had already synced, and the old keys. What they lose: all future edits and new photos, server access to anything (old blobs and updates included), and the ability to write anything others will accept. **Deep rotation** (optional, for abuse cases): re-encrypt every blob with new keys and delete the old R2 objects; this matters only if the removed person also gets the server's ciphertext (for example, a server breach).

### 9.1 Rotating the master key

Rotating tree keys does not change the master key, so an old secret (a replaced recovery kit, a former password, a former trustee set) plus an old copy of the matching wrap, from a backup or a copy of the database, would still open the account. So the master key itself rotates (`rotateMasterKey`):

- **A new master key alone revokes nobody** (review 2, F5). Whoever holds an old secret with a copy of the old wrap and bundle already has the identity keys, which open every later tree key wrap and certify new devices. So (brief 31) **identity keys are replaced whenever access must be revoked**: removing a lost or stolen device, a leaked password, removing or replacing a trustee, replacing the recovery kit, and after any recovery. `rotateMasterKey` takes the reason and decides; only `hygiene` keeps the identity, and the app never presents that as revoking anyone.
- **What the client does:** new UMK; new key bundle with the next bundle version; a fresh wrap for every unlock method that stays (methods not listed are deleted); a new vault (every vault record encrypted again under the new vault key); the local key of this device wrapped again; and, if trusted-relative recovery is on, a new secret, set id and shares (§5).
- **Replacing the identity** (F4): every device gets a certificate under the new identity and **keeps the old one**. The key bundle keeps the old identity secrets until every tree has moved (`retireMovedIdentities`, fed with every tree's view) and the old public keys for good. In each tree the device uses the identity that tree's log records (`identityForTree`): old certificate and old box key until the log shows the new one. The server keeps every certificate and the earlier identity public keys, and verifies log appends against the identity the **log** records (data-schema §4).
- **The server** requires a fresh passkey, password or kit proof and a signature by the current identity over the whole request (review 3, M5; data-schema §4), applies the new bundle, wraps and certificate in one transaction with compare-and-set on the bundle version, deletes the old wraps, and ends every other session. A new trusted-relative share set is a separate `configureSocial` call (deferred in the pilot).
- **Other devices** of the account cannot unwrap the old UMK into the new bundle. They unlock again with a method that was rewrapped, or are linked again.
- **Other members learn a new identity only from the membership log.** In the pilot an owner **removes the member and invites them again** (§6.1 rule 7); until then that tree keeps the old keys, so the app shows which trees are still waiting. A tree's sole owner cannot be removed, which is why every pilot tree needs two owners. After the pilot, an `identity changed` entry may be signed by an owner **after scanning the person's new identity QR**, followed by a key rotation (`planRotation`), and an owner records their own with their old certificate (`own-identity-changed`). A server update never changes a member's keys.

A lost or revoked device keeps what it already had; rotation protects only what comes after.

## 10. Groups

- A group has a secret `GS_g` per epoch and an X25519 key derived from it. `GS_g` is sealed to each member; the group profile (name) is encrypted under `kdf(GS_g, 2, "grpprof_")`.
- Sharing a tree with a group seals `TK_e` to the group key, so new group members can read without the tree owner acting.
- **Not built yet.** A group's box key must come from the group's own signed membership log (stream kind 2, reserved), never from the server; `GET /groups/:id` no longer returns it. `wrapTreeKey` will accept it only as a verified group key.
- Removing a group member: an admin rotates `GS_(g+1)`. Every tree shared with the group is marked "rotation needed"; the next online owner of each tree rotates it automatically (§9). The server cuts the removed member's access at once, so the gap is only cryptographic.
- Cost is O(members + trees shared with the group) per removal, fine for groups under a few hundred. MLS (RFC 9420) gives O(log n) updates and forward secrecy for large groups; keep it as an upgrade path if groups grow to thousands.

## 11. Multiple devices

- **Restoring a backup on a phone that holds a shared family** (decided 2026-12-05). A backup is the documents and the photos: it holds no membership log, keys or device certificates, and restore never writes them. The shared documents belong to every member and arrive through sync, so a backup is never merged into them as raw Yjs state: structs under other devices' client ids could not be sent by this phone, and the phone would drift from the family. Instead, if the backup is of the same family (same tree id), the records it holds that the shared tree lacks (people, unions, parent links, places, sources, notes, media, same-person links, by id) are added as one ordinary change by this phone: signed, sealed and sent like any edit, undoable, and refused for a viewer. Records the tree already has stay as they are, so a restore never undoes a removal or an edit by someone else; settings and member profiles are not restored. A backup of another family is refused, because it would put two families into a record the other members never agreed to. Restoring a backup the tree already contains adds nothing and says so. The photos are kept on the phone, and any the server lacks (as after a restore under a new account, which puts the family up under a new tree id) are uploaded again under the family's keys.

- All devices of an account unlock the same UMK and identity keys. Each device has its own `DK_sign` and certificate.
- Lost device: from another device (or after recovery), revoke it. The server kills its sessions and rejects its certificates. The app also **rotates the master and identity keys** (§9.1) and, in every tree this user owns, appends `device revoked` in a rotation. Owners then remove the person and invite them again so that the tree records the new identity (pilot).
- **`device revoked` alone does not stop a thief** (review 2, N1): a device that held the identity keys can certify a new device id and write again. The app never offers revocation alone as protection against a lost or stolen phone. **Revocation is a signed log entry**, so a server cannot hide it from clients that see the log grow.

## 12. Integrity of the web app itself

The biggest practical risk to any browser E2EE app is the server sending modified JavaScript that leaks keys. Mitigations: strict CSP with no third-party scripts; Subresource Integrity on all assets; a service worker that pins the app shell (installing updates only when a signed release manifest's version increases is planned, not built: GitHub issue 40); publish release hashes (reproducible builds) so outsiders can check; consider WEBCAT/Code-Verify-style browser extensions for high-risk users. This cannot be fully solved in a PWA; state it in the threat model.

## 13. Comparison with known designs

| Design | What we borrow | What we skip and why |
|---|---|---|
| **Bitwarden** | Password → Argon2id → KEK wrapping a random account key; org (here: tree) keys sealed to member public keys; emergency access idea | Master-password-only unlock; we add passkey PRF and social recovery |
| **Proton** | Account key encrypted under a password-derived key; key transparency as a future goal | PGP; SRP login (we use an Argon2id auth key, OPAQUE later) |
| **Signal** | Safety numbers; QR device linking; sealed-sender spirit for proposals | Double Ratchet and per-message forward secrecy: a family tree is a shared, long-lived document that new members must read in full, so per-message ratchets add cost without benefit |
| **Matrix (Megolm, cross-signing, SSSS)** | Cross-signed device keys; a recovery key that unlocks a key backup; room key rotation when members leave | Per-sender ratchets; Megolm's historically complex key sharing between devices, which we avoid by account-level keys |
| **MLS (RFC 9420)** | Epochs; membership changes as signed, ordered commits | TreeKEM: groups here are small, so sealing to each member is simpler. Upgrade path for very large groups |
| **Excalidraw shared links** | Key in the URL fragment, never sent to the server (our view mode) | Link-only security as the default: forwarding a link must not grant access, so join mode needs approval |
| **tldraw** | — | Its hosted sync is not end-to-end encrypted as far as we know; it is a model for CRDT sync UX, not for crypto |

---

## Decisions needed

1. **Recovery mix.** Recommendation: passkey + mandatory printed kit for owners + optional trusted-relative recovery (3 of 5, 72-hour delay) + device linking + two-owner nudge.
2. **Invite default.** Recommendation: join mode with approval, single use, 7-day expiry; view mode opt-in with 24-hour expiry.
3. **Argon2id parameters.** Recommendation: 64 MiB, opslimit 3, re-tuned after measuring on a mid-range Android phone and an iPhone 11.
4. **Deep rotation of blobs on removal.** Recommendation: off by default, offered on "remove and block".
5. **Accept the timing leak on same-person proposals** (§8.3). Recommendation: yes, with random delays up to 24 hours.

## Objections

- BRIEF 8 names "libsodium". The standard `libsodium-wrappers` build lacks `crypto_pwhash`; we need `libsodium-wrappers-sumo` (lazy-loaded) or a separate Argon2 WASM. Not a conflict, a packaging note.

## 14. What the server can see

For every tree, private or shared: that it exists, its id, its creation and last-write times, its size (padded to buckets), the number of envelopes, which accounts are members and with which role, each member's device and identity public keys, the membership log (signed, no names), the sealed key wraps, and IP addresses at connection time (not stored or logged). For every account: its public keys, its wrapped key bundle, its login handle and email (kept apart from the account row), its devices, the size and version of its sealed vault, and when it last signed in. It sees nothing of names, dates, places, relationships, notes or the vault's contents: they are sealed with keys it never holds. A private family differs from a shared one only in that it has a single member.

For each form link (§7.1) it also sees the tree, the account that made it, when it was made and when it expires, `SHA-256(token)`, the size of the sealed link record, how many answers wait, when each arrived and its padded size, and the number, times and padded sizes of the photos with them. It does not see which person the link is about, the name in the link, or anything in an answer.

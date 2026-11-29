# Crypto design

Status: proposal from the architecture worker. All primitives come from libsodium (BRIEF 8). Function names are libsodium.js (`libsodium-wrappers-sumo`) names.

## Summary of decisions in this file

1. **Account-level identity keys, device-level signing keys.** Each account has one Ed25519 signing key and one X25519 encryption key, shared across the user's devices through a random **user master key (UMK)**. Each device also has its own Ed25519 key, certified by the identity key, which signs every update. This is the Bitwarden/Proton model with Matrix-style device certificates; it keeps sharing simple (wrap once per person, not per device).
2. **One symmetric key per tree per epoch.** It is wrapped to each member with `crypto_box_seal`. Removing a member starts a new epoch.
3. **Unlock with a passkey first, a password second.** The passkey's PRF output, or an Argon2id hash of the password, unwraps the UMK.
4. **Recovery: printed kit for everyone, trusted-relative recovery optional, device linking by QR.** Plus a structural rule: every shared tree should have two owners, so losing one account never loses the tree.
5. **Invite links default to "join" mode**: the link carries a secret in the URL fragment that authenticates both sides but no tree key; an owner approves the newcomer. A "view" mode that carries the key (Excalidraw-style) exists for short-lived read-only sharing.
6. **No public key directory.** You learn a relative's key only through an invite link, a QR scan, or a shared tree's signed membership log. This removes the classic "server swaps the key" attack on a directory. The code enforces it: functions that seal a secret to someone else accept only a `VerifiedIdentity`, which only those three sources can create. The API contract has no endpoint that returns another account's public keys.
7. Same-person proposals (BRIEF 9) travel as ordinary encrypted inbox items, with no identifier the server can link across the two trees (§8).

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
                    TK_e  (32 B random per tree per epoch e)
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
2. Old, unlocked device, **from Settings → Add a new phone**, scans it with the live camera (so the key is authentic), warns "This gives that phone your whole account", **asks for the passkey or password again**, then posts `crypto_box_seal(CBOR{UMK, accountId}, eph.pk)` through the server.
3. New device opens it, opens the key bundle, creates its `DK_sign`, certifies it with `IK_sign` and registers it.

The server relays only ciphertext; it cannot substitute `eph.pk` because the old device read it from the screen.

**The attack that needs no server (crypto review H6)** is persuading someone to scan the attacker's code. The code in `device-link.ts` enforces the short life, rejects the code everywhere else (`wrong-purpose`) and cannot seal without a fresh unlock key. The app must also keep the rules in `docs/product/workflows.md` §11: its own screen only, live camera only, plain warning, notice to every device and the email, and a button that removes the new device. Removing it rotates the master and identity keys, because it had them.

### 3.5 App lock
After 5 minutes in the background, the app **terminates the crypto Worker** and starts a new one at unlock. Wiping keys from memory (`memzero`, `dispose()`) is best effort in JS, and libsodium.js keeps copies we cannot reach, so only ending the Worker clears them. The one state we can reach, the 52-byte secretstream state, is wiped and freed after every stream. Unlock again by passkey (biometric) or password. `K_local` (random per device) is stored wrapped twice: by `K_wrapLocal` and by a non-extractable WebCrypto AES-GCM key, so stolen IndexedDB files alone are useless.

## 4. Sharing a tree

1. **Learning a key.** Owners learn a person's `IK_sign`/`IK_box` only from (a) a redeemed invite whose binding MAC verifies (§7), (b) a QR scan in person, or (c) a verified membership log. Never from `/members` or any other server list. Each profile shows a **safety code**: 30 digits in six groups of five (about 99 bits), derived from `crypto_generichash(IK_sign.pk ‖ IK_box.pk)`, for comparison at a family gathering. The same screen shows the **identity QR**, which carries both public keys in full; scanning it is the stronger check. The review found the earlier 12-digit code (about 40 bits) cheap to forge.
2. **Adding.** Owner appends `MemberAdded{account, role, keys fingerprint, epoch}` to the membership log, signed by the owner's device key, and uploads `crypto_box_seal(TK_e, recipient.IK_box.pk)`. The server records the role for enforcement.
3. **Reading.** Member fetches the wrap, opens it, fetches the keyring, decrypts snapshot and updates.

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

1. **Setup.** `SR` = 32 random bytes; `KEK_sr = kdf(SR, 1, "social__")`; `wrapped_umk_sr = AEAD(KEK_sr, UMK)`; `shares = split(SR, n, t)`. For each trustee the owner builds a record (account id, set id, threshold, count, delay, the owner's two public keys, the trustee's fingerprint, the share), **signs it with the identity key** and seals record and signature to the trustee's box key. Trustees must be `VerifiedIdentity` values, distinct, and not the owner. `t ≥ 3`; default 3 of 5, delay 72 hours.
2. **Accepting.** The trustee's app checks the signature against the identity of the owner it **already knows** (tree log or QR) and the trustee fingerprint against its own, then keeps set id, threshold, delay and owner fingerprint in the vault (`acceptRecoveryShare`).
3. **Request.** The new device creates an ephemeral key pair and a request. It shows six words derived from the request key (66 bits). The server notifies trustees and every existing device and the account email.
4. **The trustee's side.** The app notes when it **first saw** the request (`observeRecoveryRequest`) and starts the owner's delay on its own clock. The trustee calls or meets the person and **types or picks the words they hear**; the app never prefills them and has no "they match" button. `resealShareForRequest` refuses on a mismatch or before the delay has passed.
5. **Identity check.** The trustee gives the requester the owner's fingerprint over a channel the server does not control: the QR code or text from `recoveryIdentityCheck` shown in person or sent by WhatsApp or SMS, or its eight words (88 bits) read aloud.
6. **Release.** The server returns the responses only after `t` trustees answered, the delay passed and nobody cancelled (any device of the account or any trustee may cancel).
7. **Combining** (`combineRecoveryShares`). The requester supplies the identity check. Only records signed by an identity that matches it count; the threshold is the signed one and never below 3, whatever arrives; a bad share is reported and skipped. The app unwraps the UMK, opens the key bundle itself and returns keys only if the bundle's public keys are the ones signed in the records and match the check.
8. **Afterwards.** Rotate the master key (§9.1), create a new `SR`, set id and shares, and delete the old wrap. Do the same after any change of trustees. If the recovery was not genuine, also replace the identity keys and rotate every owned tree.

What remains: `t` trustees acting together can take over the account whenever they like, with or without the app, if they also hold the server's ciphertext. An old set stays usable with a copy of its old wrap and old bundle until the identity keys are replaced.

**Recommendation.** Passkey as the everyday unlock; printed kit mandatory before a user becomes owner of a shared tree; trusted-relative recovery offered to elders (3 of 5, 72-hour delay); device linking always available; the app nags every tree until it has two owners.

## 6. Roles, signing and the membership log

- **Server enforces** writes: `owner`/`editor` may push document updates and snapshots, `viewer` may push only inbox items, and only owners change membership. The DO also verifies the Ed25519 signature against the device key on file, so a stolen session token without the device key cannot write.
- **Clients enforce again.** The membership log is an append-only chain: `event_n = {seq, prevHash = generichash(event_(n-1)), type, subject, role, epoch, at}`, signed by an owner's device key whose certificate chains to the owner's identity key. The genesis event is signed by the creator. Clients drop any update whose signer was not `editor`+ at that point in the log.
- **Rollback defence.** Owners write the current log head hash into the encrypted tree document (`meta.logHead`). A server that serves a stale log (hiding a removal) contradicts the document, and clients warn. Clients also remember the highest log `seq` they have seen.
- Limit: the CRDT cannot restrict an editor to "only their branch". Roles are tree-wide. Viewers propose through the inbox.

## 7. Invite links

Link: `https://<app>/j#<inviteId>.<s>` where `s = randombytes_buf(32)` (base64url). Browsers never send the fragment to the server, and messaging-app link previews fetch the URL without it.

Derived: `K_link = kdf(s, 1, "invlink_")`, `proof = kdf(s, 2, "invproof")`, `K_bind = kdf(s, 3, "invbind_")`. Server stores `proof_hash = generichash(proof)`, never `s`. The inviter keeps `s` in their vault.

**Join mode (default).**
1. `sealed_payload = AEAD(K_link, {inviter accountId, IK_sign.pk, IK_box.pk, display name, tree title hint, role})`.
2. The invitee opens the link, sees "Wanjiru invited you to the Kamau family tree", and signs in or creates an account (a passkey in two taps).
3. The invitee posts `{proof, accountId, binding_mac = crypto_auth(inviteId ‖ IK_sign.pk ‖ IK_box.pk, K_bind)}`. The server checks `proof`, uses, expiry, and records a pending redemption. **The server counts failed proofs per invite and revokes the invite after 10**, as well as limiting per client address.
4. The inviter's device checks `binding_mac` with its copy of `s` (`verifyInviteBinding`, which returns the only form of the newcomer that `wrapTreeKey` accepts). A server that swapped the invitee's keys cannot forge this MAC. The inviter sees the newcomer's name and safety code and taps Approve (or Decline). Approval adds the member (§4). At approval the inviter takes the role and the tree from **their own vault record**, not from the server's invite row, so the vault keeps the fragment, the spoken code, the role and the tree id.

Someone who intercepts or is forwarded the link gets only a pending request the inviter must approve. Default: single use, 7-day expiry, approval required. A spoken code does not protect against a server that also has the link (FORMATS.md §7).

**Handling the link (WP-14).** Browsers keep fragments in history and history sync. Read the fragment, call `history.replaceState` at once, keep it encrypted through sign-up, and never put it in a redirect, log or error report. `inviterName` and `treeTitleHint` are untrusted text from whoever made the link. A view-link holder keeps the tree key after the link expires, so revoking a view link rotates the key.

**View mode (opt-in, read-only).** `sealed_payload` also contains `TK_e`, so the link alone opens the tree in the browser without an account, as in Excalidraw's shared links. Anyone with the link can read until it expires or is revoked; revocation stops the server serving ciphertext, and if the link was ever opened by the wrong person the owner rotates the epoch. Default expiry 24 hours. Show a clear warning.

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

Removing a member, or a device reported lost by a tree owner:
1. Owner's client: `TK_(e+1) = crypto_kdf_keygen()`; seals it to every remaining member and group; builds the keyring `AEAD(K_ring(e+1), {TK_1 … TK_e})`; appends `MemberRemoved` and `KeyRotated` to the log.
2. Server applies all of this in one D1 batch with compare-and-set on `trees.current_epoch` (two owners rotating at once: the second retries), deletes the removed member's wraps, and tells the DO to drop their sockets and reject pushes at epoch `e`.
3. Owner writes a fresh snapshot under `e+1`.

What the removed person keeps: everything they had already synced, and the old keys. What they lose: all future edits and new photos, and server access to anything (old blobs and updates included). **Deep rotation** (optional, for abuse cases): re-encrypt every blob with new keys and delete the old R2 objects; this matters only if the removed person also gets the server's ciphertext (for example, a server breach).

### 9.1 Rotating the master key

Rotating tree keys does not change the master key, so an old secret (a replaced recovery kit, a former password, a former trustee set) plus an old copy of the matching wrap, from a backup or a copy of the database, would still open the account. So the master key itself rotates (`rotateMasterKey`):

- **When:** a device that may have been unlocked is lost or stolen; a trustee is removed or replaced; a trusted-relative recovery happens or is suspected to be false; a recovery kit is replaced; a password is changed because it may have leaked.
- **What the client does:** new UMK; new key bundle with the next bundle version; a fresh wrap for every unlock method that stays (methods not listed are deleted); a new vault (every vault record encrypted again under the new vault key); the local key of this device wrapped again; and, if trusted-relative recovery is on, a new secret, set id and shares (§5).
- **Identity keys** are replaced too when the lost device might have been unlocked, or after a suspected takeover: that device held them and could certify new devices. Every device then gets a new certificate.
- **The server** applies the new bundle, wraps, certificate list and share set in one transaction with compare-and-set on the bundle version, deletes the old wraps, and ends every other session.
- **Other devices** of the account cannot unwrap the old UMK into the new bundle. They unlock again with a method that was rewrapped, or are linked again.
- **Other members learn a new identity only from the membership log** (an "identity changed" entry, §6), which an owner signs **after scanning the person's new identity QR**. A server update never changes a member's keys.

A lost or revoked device keeps what it already had; rotation protects only what comes after.

## 10. Groups

- A group has a secret `GS_g` per epoch and an X25519 key derived from it. `GS_g` is sealed to each member; the group profile (name) is encrypted under `kdf(GS_g, 2, "grpprof_")`.
- Sharing a tree with a group seals `TK_e` to the group key, so new group members can read without the tree owner acting.
- Removing a group member: an admin rotates `GS_(g+1)`. Every tree shared with the group is marked "rotation needed"; the next online owner of each tree rotates it automatically (§9). The server cuts the removed member's access at once, so the gap is only cryptographic.
- Cost is O(members + trees shared with the group) per removal, fine for groups under a few hundred. MLS (RFC 9420) gives O(log n) updates and forward secrecy for large groups; keep it as an upgrade path if groups grow to thousands.

## 11. Multiple devices

- All devices of an account unlock the same UMK and identity keys. Each device has its own `DK_sign` and certificate.
- Lost device: from another device (or after recovery), revoke it. The server kills its sessions and rejects its certificate. Because the lost device held tree keys (encrypted at rest, unlocked only after passkey or password), the app rotates the trees this user owns and tells the owners of other trees, who can rotate with one tap.
- If the lost device might have been unlocked and taken, also rotate the identity keys: new `IK_sign`/`IK_box`, re-wrap the UMK-sealed bundle, and ask each tree's owner to re-seal the tree key (an owner does this for themselves).

## 12. Integrity of the web app itself

The biggest practical risk to any browser E2EE app is the server sending modified JavaScript that leaks keys. Mitigations: strict CSP with no third-party scripts; Subresource Integrity on all assets; a service worker that pins the app shell and installs updates only when the signed release manifest's version increases; publish release hashes (reproducible builds) so outsiders can check; consider WEBCAT/Code-Verify-style browser extensions for high-risk users. This cannot be fully solved in a PWA; state it in the threat model.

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

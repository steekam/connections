# Crypto review 1: `@tawi/crypto` and the protocols around it

Reviewed: `main` at `4e503fb`. Independent review of WP-02 plus the key, invite, recovery and envelope
parts of `api-contract` and `apps/api`. No code changed.

## Summary verdict

**The primitives and byte formats are sound. The protocols around them are not ready for WP-08,
WP-09 or WP-11.**

In the package itself I found no nonce reuse, no missing context binding in an AEAD, no wrong KDF
context, no signature that can be replayed under another purpose, and no function that returns a
secret key. The 119 tests pass.

The gaps are in what the package leaves to its callers and in what the specs never define:

- A malicious server can forge a trusted-relative recovery, or hand a client public keys of the
  server's choosing.
- Two values that people compare aloud are short enough to forge.
- Nobody has defined the membership log format, so nobody can write the checks that
  `openEnvelope` leaves to its caller.

No format has shipped, so every format change below is cheap now.

**Count:** 0 critical, 6 high, 10 medium, 8 low, 3 notes.

Severity assumes the threat model: the server and Cloudflare are not trusted for integrity, key
delivery or confidentiality. Nothing is rated critical because no caller exists yet. H1, H2 and H3
become critical if WP-08 or WP-11 builds on the current shapes.

### How I checked

- Read all of `packages/crypto/src`, its tests, `FORMATS.md`, the contract, `apps/api` and the specs.
- Ran the test suite, and short read-only scripts against the installed libsodium.
- Read both Shamir audit reports and compared the installed source with npm and the upstream tag.
- I did **not** run mutation tests (the command to set up a scratch copy was declined), write
  proof-of-concept exploits, or benchmark a phone. The attacks below follow from reading the code.
  Attack speeds are estimates unless marked "measured".

---

## High

### H1. A server can forge a whole trusted-relative recovery (flag 1)

**Where:** `packages/crypto/src/social-recovery.ts:25` (`MIN_THRESHOLD = 2`), `:81-116`, `:156-170`,
`:174-212`.

**Attack.** The server knows the request's public key, and a sealed box does not say who made it. So
the server invents an identity, a master key and a secret `SR'`, splits `SR'`, seals the shares to
the request key, and returns them with a matching `wrapped_umk` and key bundle. No trustee is
involved. The new phone reports success with keys the server holds. Old trees fail to open, the user
asks a co-owner to re-invite them, and the server reads that tree and everything written afterwards.

The code makes the attack easier:

- `combineRecoveryShares` takes the threshold from the shares, so two forged shares suffice.
- It checks nothing that the requester learned outside the server.
- The delay exists only on the server. `resealShareForRequest` has a comment asking the caller to
  wait and to do the voice check, and enforces neither.

**Why the fix suggested in the decisions log is not enough.** Comparing the safety code with a trustee
after recovery is the right idea, but the code has about 40 bits and the server can forge a matching
identity (H2).

**Fix.**

1. **At setup**, the owner signs each share record with the identity key. The record holds account id,
   set id, threshold, count, delay, the owner's two public keys and the trustee's fingerprint. The
   trustee checks the signature against the identity they **already** know (tree log or QR), then
   keeps those values in their vault.
2. **Request check.** Make the request words at least 6 (66 bits), or use commit-then-reveal. The
   trustee **types or picks the words they hear**. `resealShareForRequest` takes those words and fails
   on a mismatch. A "yes, they match" button is not enough.
3. **Delay.** The trustee's app counts the owner's delay from when it first saw the request, using its
   own clock, and reseals only after that.
4. **Identity check, the part that stops forgery.** The trustee gives the requester the full identity
   fingerprint over a channel the server does not control: a QR code in person, a link sent by
   WhatsApp or SMS, or at least 8 words read aloud (88 bits). `combineRecoveryShares` requires that
   fingerprint, opens the key bundle itself, and returns keys only if the bundle's public keys match.
5. The requester's code requires a threshold of at least 3 (or 2 with the delay, if the product
   keeps 2 of 3), never a value the shares alone supply.
6. After any recovery or trustee change, create a new `SR` and set id, delete the old wrap, and
   rotate the master key (M8).

### H2. Two comparison values are short enough to forge (flag 2)

**Where:** `packages/crypto/src/identity.ts:241-248` (safety code),
`social-recovery.ts:140-152` (request words), `FORMATS.md` §7.

**Safety code, about 40 bits.** An attacker who wants an identity with the same code as the victim
needs a second preimage. It is cheaper than 2^40 key generations: generate about 2^20 signing keys
and 2^20 box keys once, then hash every pair. That is 2^40 BLAKE2b calls, which I estimate at under
an hour on one GPU. People compare this code to catch exactly this substitution (in person, at invite
approval, and in the H1 fix).

**Request words, 44 bits.** A server that wants a trustee's share shows the trustee its own request
key instead of the user's. The server needs a key whose four words match. That costs about 2^44 X25519
key generations. One WASM core does 32,000 a second (measured). Optimised native or GPU code is
thousands of times faster, so I estimate hours to days. The server can hold the trustee's notification
back while it searches. Success gives the attacker the real master key and every tree.

**Fix.**

- Safety code: 30 digits in six groups of five (about 99 bits), plus a QR code with the full
  fingerprint for in-person checks. This settles decisions-log item 8: drop the 12-digit form.
- Request words: 6 words, or commit-then-reveal if four must stay (the requester publishes a hash of
  the key, the trustee adds a random value, then the requester reveals).

The spoken invite code is a different case (M3).

### H3. Public keys and recipient lists can come straight from the server

**Where:** `packages/api-contract/src/api.ts:92-96` (`GET /accounts/:accountId/keys`), `:238-244`
(`GET /trees/:treeId/members`); `tree-keys.ts:103-111`, `:271-297`;
`social-recovery.ts:81-116`.

**Failure.** `crypto-design.md` decision 6 says there is no public key directory. The contract has
one. `wrapTreeKey`, `rotateTreeKey` and `createSocialRecovery` accept any 32 bytes. If a builder uses
these endpoints:

- The server returns its own box keys as the trustees' keys at recovery setup, receives the shares,
  and takes the account without any further step.
- The server adds itself to the member list, and the next rotation seals the new tree key to it. The
  commitment does not help: the owner computes it for the real key.

**Fix.**

- Take recipients and their keys only from the verified membership log, a verified invite binding, or
  a QR scan. Never from `/members` or `/accounts/:id/keys`.
- Enforce it in types: the three functions accept a `VerifiedIdentity` that only log replay,
  `verifyInviteBinding` and QR parsing can create.
- Remove `publicKeys` from the contract. If a screen needs it, rename it to show the result is
  unverified and require a fingerprint check against the log.
- `createSocialRecovery` should also reject two trustees with the same public key.

### H4. The membership log is undefined, and the API cannot carry it (flag 4)

**Where:** `docs/architecture/crypto-design.md` §6; `data-schema.md` §3.1;
`api.ts:203-209`, `:220-224`, `:245-266`, `:298-309`; `tree-keys.ts:72-82`, `:225-254`;
`invite.ts:163-178`.

**What is missing.**

- No byte format, no statement of what the signature covers, no definition of `prevHash`. If a builder
  signs only `event`, the server can move events between trees or reorder them.
- `unwrapTreeKey` requires a commitment from the log. `data-schema.md` never mentions it, and
  `rotateKey` carries no log entry, so a rotation and its commitment cannot be written atomically.
- Approving a redemption sends only `decision`: no key wrap and no `MemberAdded`. There is no
  endpoint to remove a member or change a role.
- `openKeyring` does not check older keys against anything. A member who holds the current key,
  working with the server, can feed a newcomer false older keys.
- A newcomer has no trust anchor for the tree. The join payload has the inviter's keys but **no tree
  id**, so the server can place the invitee in a tree it made, with a log signed by its own keys, and
  read whatever the invitee adds.

**Fix (define in `@tawi/crypto`, parser in `wire` so the Worker can use it).**

```
body      = format, version | stream kind | stream id | seq | prevHash | type
            | subject account | subject sign pk | subject box pk | role | epoch
            | commitment | cutoffs (device id, last counter)* | at | signer device id
signature = sig_device(label("membership") ‖ body)
prevHash  = H(label("log-entry") ‖ previous body ‖ previous signature)
```

- Types: tree created, member added, role changed, member removed, key rotated, device revoked.
- Put the commitment in **tree created** (epoch 1) as well as member added and key rotated.
- `openKeyring` requires the commitment of every older epoch and exactly epochs `1..e-1`.
- Add the tree id to the join payload. The invitee accepts the tree only if its own `MemberAdded` is
  signed by a device of the pinned inviter. That signature covers `prevHash`, so it also fixes all
  earlier history.
- `rotateKey` and redemption approval carry their log entries and wraps in one request, applied in one
  D1 batch with compare-and-set on `seq` and epoch.
- The server checks sequence, `prevHash`, signature and that the signer is an owner.
- `MembershipLogEntry.event` is plaintext that the server must read, not `Ciphertext`.

### H5. Callers of `openEnvelope` cannot do the checks it leaves them (flag 3)

**Where:** `envelope.ts:107-157`; `FORMATS.md` §3; `data-schema.md` §2.3; `crypto-design.md` §6, §9.

**Failures.**

- **Device revocation is not signed.** It is a `revoked_at` column. A server working with whoever holds
  a stolen phone can hide it.
- **"The role at that point in the log" cannot be computed.** An envelope names no log position, `seq`
  is unsigned, and `createdAt` is whatever the author wrote.
- **A removed editor can keep writing.** They keep the old key and their device key. With the server's
  help they send a backdated envelope at the old epoch, and `openEnvelope` accepts any epoch in the
  keyring.
- **A demotion does not rotate**, so a demoted editor can still produce valid updates under the current
  key.
- **Clients can disagree.** If the decision depends on arrival order or on when a client learned of a
  revocation, some apply an update and others do not. Yjs then leaves later updates pending, and the
  trees diverge.

**Fix: the checks WP-06 and WP-09 must implement.** Every decision must depend only on signed data.
Ideally put them in one `verifyEnvelope(envelope, membershipView)` so no caller can skip one.

Rule for the log: **every removal, demotion and device revocation rotates the key**, and the
`key rotated` entry lists, per device, the last counter accepted in the closing epoch. Before
rotating, the owner syncs to the server's head.

Client, per envelope:

1. The stream is this tree, and the kind is the one expected on this channel.
2. The device certificate verifies against the identity key the **log** records for that account, and
   its account id and device id match.
3. Epoch equals the log's current epoch, or the epoch is older **and** the counter is at or below the
   listed cutoff for this device. Hold a newer epoch until the log catches up.
4. The signer's role in that epoch allows the kind: editor or owner for update and snapshot, any member
   for inbox, the account's own device for vault.
5. A revoked device has no envelopes above its cutoff.
6. Counters per (kind, device) are consecutive. A gap means something was withheld: fetch again, then
   warn.
7. Every Yjs struct belongs to a listed client id that this device may use (M6).
8. Inbox: `proposedBy` and `by` equal the signer's account; only editors and owners may review; only
   the proposer may withdraw.
9. Never authorise on `createdAt`.

Durable Object, per push: signature under the device key on file; header device is the session's
device; stream is this object's tree; role allows the kind; epoch is current; counter is the previous
one plus one; device not revoked.

Against withholding, WP-06 puts the log head (`seq`, hash) the author had seen, and a state vector, in
each body. Snapshots also carry the per-device counters they cover. Clients can then detect a hidden
log entry or a missing envelope. A server that shows one member nothing new at all stays undetectable.

An alternative to cutoffs is a log position in the signed header. It is weaker, because a removed
member can simply claim an old position.

### H6. A victim can be talked into scanning an attacker's "add device" code

**Where:** `device-link.ts:71-88`; `crypto-design.md` §3.4.

**Attack.** No server compromise is needed. An attacker opens "sign in on a new phone", sends or shows
the QR code, and says "scan this to join the family". The victim scans and confirms. Their phone seals
the master key to the attacker's key, and the attacker owns the account. Elders are the likely target.

**Fix (WP-08).**

- Accept `TAWI-DL1` codes only inside Settings → "Add a new phone". Every other scanner rejects them
  with a warning.
- Scan with the live camera only, never from a photo or a link, and expire requests after about two
  minutes.
- Say plainly: "This gives that phone your whole account. Continue only if you are holding it."
- Ask for the passkey or password again immediately before sealing.
- Tell every device and the account email, with a button that removes the new device. Removal must
  rotate the master and identity keys, since the new device has them (M8).

---

## Medium

### M1. Account creation cannot work with the current contract (flag 5)

**Where:** `api.ts:49-53`, `:149-155`; `apps/api/migrations/0001_init.sql:85`.

`NewDevice.certificate` is `Signature` (exactly 64 bytes). `issueDeviceCertificate` returns the signed
fields plus the signature, 162 bytes with 26-character ids. Every sign-up would fail validation.

**Fix.** `Bytes(64, 256)`. The Worker parses it with `wire.parseDeviceCertificate`, checks account id,
device id and device key against the request, and verifies the signature with the account's `signPk`.
Narrow `.oxlintrc.json:25`, which currently bans `@tawi/crypto/wire` too.

A related loop needs a design: password login takes a `deviceId`, `sessions.device_id` references
`devices`, `devices.add` needs a session, and the certificate needs the identity key that the client
gets only after login. Issue a short-lived enrolment session that can only fetch the key bundle and
register one device.

### M2. `authVerifier` invites a pass-the-hash bug (flag 5)

**Where:** `api.ts:55-63`, `:115-123`, `:168-172`; `schemas.ts:35`.

If the client sends `SHA-256(authKey)` and the server compares it with the stored value, a leaked
database is enough to sign in.

**Fix.**

- Name the request field `authKey` on create, login and kit. The server stores
  `SHA-256(authKey)` and compares with `crypto.subtle.timingSafeEqual`, with a dummy compare for
  unknown logins. Add a test that sending the stored value fails.
- Validate parameters at registration: salt exactly 16 bytes (the contract allows 16–32, the crypto
  package rejects anything but 16), `opslimit` 3–16, `memlimit` 64–512 MiB and a multiple of 1024.
- Fake parameters for unknown logins must have the same shape and stay stable.
- The roadmap asks for OPAQUE in WP-08 and `crypto-design.md` defers it. Record the choice.

### M3. Guessing limits are per IP only; the spoken code depends on them (flag 2)

**Where:** `apps/api/src/middleware.ts:47-67`; `invite.ts:49-51`, `:107-135`.

The server releases the invite payload only for a correct proof, so someone who holds only the link
must guess the code online. At 10 tries a minute per IP, 10^6 codes take 69 days from one address but
under two hours from 1,000. The same limit is the only brake on password guessing for one account.

**Fix.**

- Count failed proofs per invite and revoke after 10. Then a link thief succeeds with probability at
  most 1 in 100,000, and 6 digits are enough. No PAKE is needed.
- Count failed logins per account, as well as per IP.
- State in `FORMATS.md` that the code does **not** protect against a server that also has the link: it
  holds `proofHash` and can try all codes offline in about 25 core-hours (89 ms each, measured).
- At approval, the inviter takes the role and tree from their **own** vault record, not the server's
  invite row, and wraps to exactly the keys whose binding MAC verified. The vault must keep the
  fragment and the spoken code to re-derive the invite keys.

### M4. Recovery and passkey flows have gaps in the contract and schema

**Where:** `api.ts:124-140`, `:166-194`; `0001_init.sql:38-72`.

- No column or field holds the social-recovery `wrapped_umk`.
- The server must release it, and the key bundle, only after enough distinct listed trustees have
  responded, the delay has passed and nobody cancelled. This gate is the only thing that stops enough
  colluding trustees, who can combine their own shares at any time without the app.
- The requester has no endpoint to collect responses. Before releasing anything, the server must make
  the requester prove they hold the request key (a challenge sealed to it).
- `requestCreate` needs an account id and set id that someone with no devices cannot know. It is also
  unauthenticated, so anyone who knows an account id can pester its trustees.
- The owner-chosen delay has no column (brief 28).
- `recovery_kits.kit_id` has no unique index.
- `passkeyOptions` returns no PRF salt. Use one fixed app-wide PRF salt (the output already differs
  per credential), or return per-credential salts. Challenges must be single use.

### M5. Replay protection can lose data, and the kind check is optional

**Where:** `envelope.ts:114-120`, `:135`, `:159-185`.

- `kinds` is optional. A caller who omits it can apply an inbox envelope, which a viewer may send, as a
  document update.
- `ReplayGuard` rejects any lower counter for good. If counter 5 arrives before 4, because of a retry
  or two open tabs, update 4 is lost on that client and not on others.
- It accepts gaps silently.
- Its key is (kind, stream, device id), not the signer's key. Two accounts that claim one device id
  share a counter.

**Fix.** Make `kinds` required. Allocate and persist the counter in one transaction before sending, send
in order from one tab, and have the Durable Object reject anything but previous + 1. Make the guard
report gaps, and key it by the signer's public key.

### M6. Snapshots, client ids and the log head are weaker than the specs assume

**Where:** `data-schema.md` §2.3, §2.6; `crypto-design.md` §6.

- A snapshot contains everyone's structs, so the client-id check cannot apply. An editor can write a
  snapshot that puts words under another member's client id. A newcomer cannot tell.
- "No client id was first claimed by another device" depends on arrival order, which the server
  controls, so clients can disagree.
- "Owners write the log head into `meta.logHead`": any editor can write that Yjs field.

**Fix.** Treat attribution as authentic only where it comes from a signed update envelope. Prefer
owner snapshots, and label history that comes from a snapshot as unverified. Decide client-id
ownership by server `seq` and record the owners in each snapshot; accept that a server colluding with
an editor can still confuse attribution. Carry the log head in the signed envelope body (H5), not in
the document.

### M7. Photos are not tied to the editor who added them (flag 6)

**Where:** `blob.ts:8-28`; `packages/domain/src/records.ts:235-262`.

A blob is encrypted but not signed. Any viewer can derive its key from the tree key, so a viewer
working with the server can swap a certificate or photo for another. A removed member can do the same
for old blobs.

**Fix.** Store `H(encrypted blob)` for the photo and thumbnail in `MediaAsset`, which travels in signed
envelopes, and check it before decrypting.

**On flag 6: keep blob keys sealed under the tree key.** Raw keys would add an export path and gain
nothing, since everyone who reads the document holds the tree key. Moving a photo to another tree means
open, then reseal, which the current functions support. Update the `records.ts:239` comment.

### M8. The master key never changes

**Where:** `crypto-design.md` §5, §9, §11; `umk.ts`.

Removing a trustee, replacing a recovery kit, changing a password or revoking a stolen phone leaves the
master key the same. An old secret plus an old copy of the matching wrap (a backup or database copy)
still opens the account. A stolen unlocked phone holds the master key and identity keys, so it can
also certify new devices; "rotate identity keys, same master key" lets it open the new bundle.

**Fix.** Define master-key rotation (new key, new bundle, new wraps for every method, new vault), and
use it for a lost unlocked device, a removed trustee and a suspected recovery. Define how other members
learn a new identity: a log entry plus a fresh safety-code check, not a server update.

### M9. A weak password undoes the encryption

**Where:** `unlock.ts:40-46`; `backup.ts:89-92`.

Whoever holds the database can test passwords against `auth_verifier` or `wrapped_umk`, one Argon2id
per guess (117 ms here, measured). A common password falls quickly and then the tree is readable. Only
the empty password is rejected, for accounts and for backups, which sit in a third party's cloud.

**Fix.** In WP-08, require a minimum strength (length plus a check against common passwords), offer a
generated passphrase, and keep passkey-only as the default. Update threat model §4.1.

### M10. Field-level privacy cannot be enforced with one key per tree

**Where:** `docs/BRIEF.md` 13 and 22; `threat-model.md` §4.4.

"Viewers do not see living people's details" and "hidden persons are visible to owners only" are screen
rules. Every viewer, and every view link, holds the key to the whole document.

**Fix.** Either say this plainly in the product and threat model, or encrypt restricted fields under a
second key. That second option is a format decision, so make it before WP-06 fixes the document layout.

---

## Low

### L1. libsodium.js leaves secrets in WASM memory (flag 7)

**Where:** `stream.ts:43`, `:72`.

Confirmed: `secretstream` `init_push` and `init_pull` allocate a 52-byte state that the wrapper never
frees, and that state holds key material. The log's "cannot be freed" is true only of the public API:
the installed build exposes `sodium.libsodium._free` and `HEAPU8`. **Fix:** after each stream, zero the
52 bytes and free them. Other wrappers free their key copies without wiping, so `dispose()` is best
effort; terminate the crypto worker when the app locks.

### L2. The server can serve an old key bundle

**Where:** `identity.ts:138-171`. The bundle has no version, and `openKeyBundle` does not compare its
public keys with the published ones. After an identity rotation the server can bring back the old
identity. **Fix:** bind `keyBundleVer` into the header, remember the highest seen, and compare keys.

### L3. Small API hazards

- `crypto_box_seal` to an invalid (low-order) key throws a plain `Error`, not `CryptoError`
  (`primitives.ts:54`, verified). Catch and convert it.
- `JSON.stringify` of `InviteKeys` prints `proof`, and of `DeviceLinkRequest` prints the public key that
  must never reach the server (`invite.ts:68-82`, `device-link.ts:24-35`). Use private fields with
  getters.
- `unlockInvite` holds the live secret across an `await`; disposing the link meanwhile would derive keys
  from zeros. Copy it first.

### L4. One bad share breaks recovery

**Where:** `social-recovery.ts:202-205`. All shares given are combined, so one faulty or hostile
trustee (or the server) makes recovery fail with a bare decrypt error. **Fix:** when the master key
does not open, try other subsets of size `t` and name the share at fault.

### L5. Handling of invite links

**Where:** WP-14. The fragment never reaches the server, but it does reach browser history and history
sync. Read it, call `history.replaceState` at once, keep it encrypted through sign-up, and never put it
in a redirect, log or error report. `inviterName` and `treeTitleHint` are untrusted text from anyone who
made the link. A view-link holder keeps the tree key after expiry, so rotate when a view link is revoked.

### L6. Cookie sessions on the sync socket need an Origin check

**Where:** `apps/api/src/http/sync.ts`; brief 28. A WebSocket cannot send the custom header, and
`SameSite=Strict` still lets another subdomain connect. **Fix (WP-08/09):** require an exact `Origin`.

### L7. Tamper tests prove less than they seem

**Where:** `packages/crypto/test`.

- Most envelope bit flips fail at the signature, so they say nothing about the AEAD binding. Only the
  re-sign test does, and it covers `kind` and `counter`, not stream, device, epoch or flags.
- For key bundle, key wrap, UMK wrap, keyring and local records, a string comparison rejects the wrong
  context before AEAD runs. By reading, only the stored vectors would catch a dropped AAD.
- Vectors come from the implementation itself. Only BIP39, RFC 4648, Argon2id and WebCrypto Ed25519
  are checked against something independent.

**Fix.** Add re-signed header swaps for every field, tests that relabel a ciphertext past the string
check, and a second small implementation (for example in Node) that decodes `vectors.json`. Run a
mutation pass; I did not.

### L8. Backups

**Where:** `backup.ts`. A backup stays readable with an old kit after the kit is replaced; say so. The
cloud account owner can serve an older file, so show `createdAt` before restoring, and never let a
restore silently overwrite newer data or reinstate revoked access.

---

## Notes

### N1. Shamir library: audited, adopt `shamir-secret-sharing` 0.0.4 (flag 7)

| Audit | When and effort | Code | Findings |
|---|---|---|---|
| Cure53 | February 2023, 2 days | `3383ad9` (0.0.1-beta.6) | 1 high (top coefficient may be zero), 2 info (efficiency, cache timing) |
| Zellic | June 2023, 2 person-days | `cd8422d` (0.0.2) | 1, low impact (missing input bounds), fixed |

- The installed source matches the npm tarball and the `v0.0.4` tag.
- Since Zellic's commit: bounds checks, an error on evaluating at zero, comments, and a **revert** of
  the change made for Cure53's high finding.
- The revert is correct. Coefficients must be uniformly random, zero included; forcing a non-zero one
  lets `t − 1` holders rule out one value per byte. The audit's advice was wrong.
- Cure53 marks cache timing as fixed, but 0.0.4 still uses lookup tables. This is acceptable here.
- Neither audit covers 0.0.4 exactly, and both were short. Keep the version pinned.
- The library does not check the result; our unlock step does. See H1 and L4.

### N2. Argon2id parameters (flag 7)

64 MiB with 3 passes is well above OWASP's minimum (19 MiB, 2 passes). Measured in Node on this Mac:
117 ms for a password, 89 ms for a spoken code. **Low-end phones remain unmeasured.** Benchmark a
2 GB Android phone and an older iPhone before the first real account. The client floor equals the
default, so lowering it later needs new clients everywhere first. WASM memory does not shrink, so run
Argon2id in a short-lived worker. The server can also ask for up to 512 MiB and 16 passes and stall a
phone; consider lower ceilings.

### N3. What is sound, and what is not built

Sound: random 24-byte XChaCha nonces everywhere; context ids in every AEAD header; distinct KDF
contexts; purpose labels on signatures; strict parsers with fixed versions and no downgrade path;
password floors; rejection sampling; constant-time tag and commitment checks; fixed error messages with
no secrets; the API logger's allow-list; the tree-key commitment itself; the invite binding MAC.

Not built, so not reviewed: group keys, sealed same-person references, passkey verification, sessions,
sync, and application integrity (`crypto-design.md` §12).

---

## Must fix before building on it

**Before WP-06 (sync core)**

1. H5: agree the acceptance rules, the cutoffs, and the log head and state vector in the body.
2. H4: define the log entry format that those rules read.
3. M5: required `kinds` and consecutive counters.
4. M6: client-id ownership, snapshot trust, where the log head lives.
5. M10: decide whether restricted fields need a second key.

**Before WP-08 (auth and accounts)**

1. H2: lengthen the safety code.
2. H3: remove or fence the key directory.
3. H6: device-link safeguards.
4. M1 and M2: certificate type, enrolment session, `authKey`.
5. M3: per-account and per-invite attempt counts.
6. M4: recovery tables, release gate and passkey salt.
7. M8 and M9: master-key rotation and password strength.
8. N2: benchmark Argon2id and fix the floor.

**Before WP-09 (sync Durable Object)**

1. H4: the server's log checks and atomic rotation.
2. H5: the Durable Object's push checks.
3. L6: the `Origin` check.

**Also, before their own packages:** H1 and H2 (request words) before WP-11 and any recovery screen;
H4's tree id in the join payload, M3 and L5 before WP-14; M7 before WP-12 stores photos.

---

## Fix status

Added by the implementer on 2026-11-29. **These fixes have not been independently re-reviewed.**
The text above is unchanged.

**Fixed** means code with tests in `@tawi/crypto` or `@tawi/api-contract`. **Spec-only** means the
design docs say what to build and no code enforces it yet. **Deferred to WP-xx** names the work left
for that package.

Commits: A `204f153` (formats and identities), B `55ec97c` (trusted-relative recovery),
C `9419587` (device linking), D `10c190a` (membership log, acceptance rules, details key),
E `75317e4` (specs for D), F `82a1755` (two anchor holes found while checking D).

| Finding | Status | Commits | Left to do |
|---|---|---|---|
| H1 forged recovery | Fixed | B | WP-08: release gate and notices. WP-11: screens (workflows §9) |
| H2 short comparison values | Fixed | A | — |
| H3 keys from the server | Fixed | A, D | Group keys need their own verified log before groups are built |
| H4 membership log | Fixed (format, replay, contract) | D, E, F | WP-08/09: server append checks and one-batch rotation |
| H5 envelope acceptance | Fixed (client rules, push rule) | D, E | WP-06: persist guard, registry and head; check Yjs structs; inbox author rules; rebuild on a late cutoff. WP-09: call `checkEnvelopePush`; refuse low cutoffs |
| H6 device-link phishing | Fixed (expiry, purpose, re-auth); UX spec-only | C | WP-08/11: workflows §11; pairing endpoints |
| M1 account creation | Fixed (contract, wire parser) | A | WP-08: verify certificates; enrolment sessions |
| M2 `authKey` | Fixed (contract) | A | WP-08: hash and compare; test that the stored value fails |
| M3 guessing limits | Spec-only | A | WP-08: per-account counts. WP-14: per-invite counts, role from the vault |
| M4 recovery and passkey gaps | Fixed (contract, schema, passkey salt) | A, B | WP-08: migration, release gate, single-use challenges |
| M5 replay | Fixed | A, D | WP-06: allocate and send counters in order. WP-09: previous + 1 |
| M6 snapshots and client ids | Fixed (registry, log head in envelope); snapshots spec-only | D, E | WP-06: snapshot coverage fields; label unverified history |
| M7 photos | Fixed | A | WP-12: store `blobHash` |
| M8 master key rotation | Fixed | A, D | WP-08: apply it in one transaction |
| M9 weak passwords | Fixed | A | WP-08: sign-up screens; consider a larger breach list |
| M10 field privacy | Fixed (details key and kinds); document split spec-only | D, E | WP-06: second Y.Doc (data-schema §2.2) |
| L1 secrets in WASM memory | Fixed | A | WP-08: terminate the crypto worker on lock |
| L2 old key bundle | Fixed | A | WP-08: remember the highest version |
| L3 API hazards | Fixed | A | — |
| L4 one bad share | Fixed | B | — |
| L5 invite links | Spec-only | A | WP-14 |
| L6 socket `Origin` | Spec-only | E | WP-09 |
| L7 tamper tests | Fixed | A, B, C, D | The second decoder skips sealed boxes, Argon2id, secretstream and shares |
| L8 backups | Spec-only (threat model §4.6) | A | The package that builds restore (brief 25) |
| N1 Shamir | Fixed | A | Already pinned at 0.0.4; no home-made Shamir existed |
| N2 Argon2id on phones | Deferred to WP-08 | — | Benchmark a 2 GB Android phone and an older iPhone |
| N3 | No action | — | — |

**Mutation pass** (the review did not run one): 28 deliberate bugs, vector tests excluded. Tests for
the log's hash chain and the share parser's threshold floor were missing and were added. Two
mutants still survive because a second check rejects the same input: the identity check on each
share (the key bundle check also rejects) and the threshold floor when combining (the parser also
rejects).

**Found while fixing, still open**

1. **Editors cannot send join invites.** Brief 13 lets editors re-share, but a newcomer trusts the
   log only if their inviter signed the entry that added them, and only owners sign entries.
2. **A member who is not an owner cannot revoke their own lost device in a tree**; an owner appends
   the revocation and rotation.
3. **A client may apply an envelope that a later rotation excludes**, if the server fed it something
   the owner never saw. WP-06 must rebuild in that case.
4. **An old trustee set stays usable** with a copy of its old wrap and bundle until the identity keys
   are replaced.

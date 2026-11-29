# Crypto review 2: the fixes to review 1

Reviewed: `main` on 2026-11-29. The fixes are commits `204f153` to `82a1755`. Independent review,
no code changed.

## Verdict

**The fixes are a large improvement, but WP-06 should not build on them yet.** Three high findings
need design changes, and two of those change byte formats. Changing formats is still cheap because
nothing has shipped.

1. A removed editor, helped by the server, can still rewrite what they wrote before removal.
2. The snapshot rules let any editor make new devices silently ignore another member's edits.
3. One lying trustee, helped by the server, can still forge a trusted-relative recovery.

The primitives, the byte parsers, the log's hash chain, the log anchors, the short-value lengths and
the device-link checks hold up.

**Count:** 0 critical, 3 high, 5 medium, 7 low, 3 notes.

### How I checked

- Read the changed source, `FORMATS.md`, the contract and the specs named in the brief for this
  review. I did not read `independent.test.ts`, `vectors.test.ts` or the wire parsers in depth.
- Ran the tests in a scratch copy: 221 crypto tests and the contract tests pass.
- Reverted about 75 fix checks one at a time in that copy and ran the tests again.
- Wrote proof-of-concept tests. "**Shown**" below means a test ran the attack against the current
  code. "**By reading**" means I did not run it.

---

## High

### F1. A cutoff records a counter, not what was written (shown)

**Where:** `packages/crypto/src/log-wire.ts:71-77` (`Cutoff`), `acceptance.ts:113-120`,
`docs/architecture/threat-model.md:64`.

**Attack.** Juma writes envelope 1: "Born 1950". The owner removes Juma and rotates with the cutoff
`Juma = 1`. Juma still holds the old tree key and his device key, so he seals a different envelope 1.
The server gives the forged one to any reader who has not yet processed counter 1: a phone that was
offline, a reinstalled app, a new device. `openTreeEnvelope` accepts it. My test accepted both
versions.

- Two honest readers end up with different trees, and neither can tell.
- Juma can rewrite every envelope up to his cutoff, including ones that delete people.
- A stolen device can do the same up to the cutoff recorded when it is revoked.
- The threat model says a removed member "cannot write anything others accept, even backdated with
  the server's help". That is false.

**Fix (a format change, before WP-06).**

1. Add `prevHash` to the envelope header: the hash of the previous envelope of the same (kind,
   stream, device), zeros for counter 1.
2. Add the hash of the last accepted envelope to each `Cutoff`.
3. `ReplayGuard` keeps (counter, hash) and rejects an envelope whose `prevHash` does not match.
4. For a closed epoch, hold a device's envelopes until the chain reaches the cutoff hash, then apply
   them.
5. The Durable Object checks `prevHash` on push. After `epoch-stale`, the client re-seals its whole
   outbox in order, because re-sealing one envelope changes every later `prevHash`.

### F2. An editor's snapshot can silence another member (by reading)

**Where:** `data-schema.md:260-263`, `crypto-design.md:212-213`, `envelope.ts:228-238`
(`advanceTo`), `acceptance.ts:21-46`.

The spec tells a client that starts from a snapshot to call `ReplayGuard.advanceTo` with the
snapshot's counters and to seed `ClientIdRegistry` with its owners. Any editor may write a snapshot,
and nothing checks those numbers.

**Attack.** Juma, an editor, writes a snapshot that says Wanjiru's phone has reached update counter
1,000,000, and that Wanjiru's Yjs client id belongs to Juma's device. Every new device that loads it
rejects Wanjiru's real updates as `replay` (or as a client id owned by someone else). `advanceTo`
never lowers a counter, so the damage stays after Juma is removed. Wanjiru is not told.

The same snapshot's plaintext `coversSeq` also drives pruning: after 30 days the Durable Object
deletes the updates it claims to cover, even if the snapshot dropped them. The state-vector defence
only protects clients that already hold local state.

**Fix (before WP-06).**

- Record (counter, hash) per stream in a snapshot, using the chain from F1.
- If an envelope whose server `seq` is above `coversSeq` has a counter at or below the snapshot's, or
  does not chain from the recorded hash, reject **the snapshot**, not the envelope.
- Seed client-id owners only from owner-signed snapshots.
- Prune only behind an owner's snapshot.

### F3. One trustee and the server can forge a recovery (shown)

**Where:** `social-recovery.ts:393-472` (one `identityCheck`), `threat-model.md:56`.

The fix does what review 1's H1 asked, but that advice left a gap, and the gap was mine to find: the
requester believes **one** identity check, whoever sends it.

**Attack.** The server (or whoever controls it) knows the request's public key. It creates its own
identity, master key and 3-of-3 share set under the victim's account id, and seals the shares to the
request key. One trustee, who lies or whose WhatsApp or SMS is spoofed, sends the requester the check
code of that identity. `combineRecoveryShares` succeeds and the new phone holds the attacker's keys.
No other trustee takes part, and neither the threshold nor the delay applies.

The user then asks a co-owner to re-add them, the co-owner scans the new QR code, and the attacker
reads the tree. A 3-of-5 setup was chosen so that one relative cannot do this.

**Fix (before WP-11).**

- Make `combineRecoveryShares` take at least two identity checks that agree, and have the screen say
  "call a second helper". The code cannot prove the two came from different people, but the attacker
  now has to fool two conversations.
- Tell the user to stop if their old trees do not appear after recovery.
- Correct the threat model: today the claim holds only if every channel that carries a check code is
  honest.

---

## Medium

### F4. Replacing identity keys does not work end to end (partly shown)

**Where:** `data-schema.md:385-393` (one certificate per device), `crypto-design.md:208`, `:279-282`,
`identity.ts:143-162` (one identity per bundle), `acceptance.ts:101-108`.

Replacing the identity is the remedy for a stolen unlocked phone. Four things break it:

1. **Old envelopes become unreadable.** A client verifies an old envelope against the identity the log
   recorded for that epoch. The server keeps only the newest certificate, so new readers get
   `bad-signature` for every earlier envelope.
2. **The member's stream jams.** After a refused envelope, every later envelope from that device is
   held as `gap` for good (shown).
3. **The server rejects the owner's own entry.** `identity changed` is signed with the **old**
   certificate, but the append check verifies certificates with the account's `signPk`, which is now
   the new one. Anything a re-certified device writes before the owner records the change is refused
   too.
4. **The old identity is thrown away too early.** Tree keys stay wrapped to the old box key until
   each tree's owner scans the new QR code. The new bundle holds only the new identity, so a new
   device cannot open those trees. A sole owner who loses the old certificate cannot record the
   change at all.

**Fix (decide before WP-08).** Keep every certificate, keyed by (device id, identity key). The server
verifies log appends against the identity the **log** records. A device keeps using its old
certificate in a tree until that tree's log shows the new identity. The bundle keeps old identity
secrets until every tree has moved.

### F5. Rotating the master key alone locks nobody out (shown)

**Where:** `rotate.ts:28-53`, `crypto-design.md:273-281`.

With `replaceIdentity: false`, the identity keys stay. Whoever holds an old secret plus a copy of the
old wrap and old bundle already has those keys. They can open every future tree key wrap (shown, for
epoch 2) and certify new devices. The design uses this mode for a removed trustee, a replaced recovery
kit and a leaked password. In each case the rotation protects only the vault and local data. The test
"an old secret with an old wrap no longer opens the account" checks only that the old secret cannot
open the **new** wrap.

**Fix.** Either replace the identity in all those cases (which needs F4 first), or say plainly in the
design and in the app that someone who copied the old data keeps access until identity keys change.

### F6. A "verified" identity is not tied to the tree that verified it (shown)

**Where:** `verified-identity.ts:14-33`, `membership.ts:209-220`, `:445-452`, `tree-keys.ts:128`,
`social-recovery.ts:135-189`, `:228-244`.

- **Across trees.** Mallory invites Wanjiru to Mallory's tree and adds an entry that gives account
  `njeri` Mallory's keys. `view.member('njeri').identity` is a `VerifiedIdentity`, and
  `wrapTreeKey` accepts it for **Wanjiru's** tree key, and `createSocialRecovery` accepts it as a
  trustee. "Pick people from a shared family" (workflows §9) invites exactly this mistake. "Compare
  safety codes first" is advice that no code enforces.
- **Within a tree.** Any co-owner can append `identity changed` for another member, including another
  owner, with keys of the co-owner's choosing. Nothing in the log proves that anyone scanned a QR
  code. The victim's own replay still succeeds (shown). The co-owner then receives the victim's wraps
  and can write under the victim's name.

**Fix (before WP-08).**

- Put `treeId` on identities that come from a log. `wrapTreeKey` requires it to match the key's tree,
  unless the identity came from an invite or a QR scan.
- `createSocialRecovery` and `acceptRecoveryShare` accept only a QR scan, or require an explicit
  safety-code confirmation.
- Give `replayMembershipLog` the reader's own public keys and fail loudly when the log records others.
- Tell every member when someone's identity changes, and ask them to compare safety codes again.

### F7. A push can slip in between the cutoff check and the rotation (by reading)

**Where:** `data-schema.md:251`, `crypto-design.md:208`.

The Durable Object checks the cutoffs, **then** D1 applies the rotation. A push accepted in between is
at the old epoch and above the cutoff. The author gets an acknowledgement, every reader rejects the
envelope, and the author's later envelopes are held as `gap`. The edit is lost and the stream jams.

**Fix (before WP-09).** Run the rotation through the Durable Object: it stops accepting pushes,
checks the cutoffs, commits D1, adopts the new epoch and only then accepts pushes again.

### F8. Brief 30 cannot be built on the current log (shown)

**Where:** `membership.ts:404-409`, `:510-512`, `crypto-design.md:242`.

The brief now says an editor may create a join invite and an owner admits. The invite anchor requires
the **inviter** to sign the `member added` entry, and only owners sign entries. A newcomer invited by
an editor gets `fork` every time.

**Suggested design (decide before WP-08, build in WP-14).**

- The invite payload carries the inviter's log head, as view links already do.
- The newcomer accepts a log that contains that head and adds them **after** it. Replay already
  requires an owner's signature on that entry, and the head fixes the earlier history.
- The editor checks the binding MAC and posts a signed inbox item with the newcomer's keys. The owner
  admits on that attestation and compares the safety code. The editor must not post the link secret:
  every member can read the inbox.
- The owner caps the role and details access at what the editor holds.

---

## Low

### F9. Some tests pass for the wrong reason

I reverted these checks and every test still passed:

| Check | Why the test does not catch it |
|---|---|
| An owner cannot remove or demote themselves (`membership.ts:419`, `:428`) | The test's rotation is signed by the same person, who is then no longer an owner (`membership.test.ts:326`) |
| Nothing is added or promoted before a pending rotation (`:363`, `:420`) | The log also ends with the rotation pending, which fails anyway (`:290`) |
| The invite anchor checks the newcomer's own keys (`:406`) | The "swapped keys" log is a different family, so the inviter check fails first (`:490`) |
| Sequence numbers (`:334`) | The hash chain covers it |
| The login endpoint takes `authKey` | The test checks only registration (`contract.test.ts:86`) |

**Fix.** Sign the follow-up rotation with a second owner, append the rotation after the early add, and
swap keys within the same family.

### F10. Old share sets and trustee vetoes (shown for the first)

- A share record has no date or version. A server can replay an older set to a trustee, and
  `acceptRecoveryShare` accepts it over the newer one. Recovery then fails when it is needed. **Fix:**
  sign a generation number and keep only the newest.
- Any single trustee can cancel every request (`api.ts:302`), and unauthenticated requests share a
  per-account daily limit that a stranger can use up. The threat model says "a faulty trustee cannot
  block recovery" (`threat-model.md:44`). Correct the claim or require two cancellations from
  trustees.

### F11. A large rotation does not fit the API

`LogEntry` allows 64 KiB (`api.ts:327`), about 1,590 cutoffs. The crypto package allows 4,096
(`log-wire.ts:67`). A tree with many devices could then not rotate, so nobody could be removed. F1
makes each cutoff 32 bytes longer. **Fix:** raise the limit or split cutoffs across entries.

### F12. Rollback and forks that anchors do not stop

- A removed co-owner plus the server can fork the log from before the removal. This fools anyone who
  has not seen the removal, including a newcomer holding that co-owner's invite.
- `created-by-me` has no minimum head. A creator must use `known` after the first read, or the app
  accepts any older prefix. Let one anchor require both.
- A new or recovered device takes its heads from the vault, which the server can serve old.

**Fix.** Document these limits in the threat model and revoke a removed owner's pending invites.

### F13. Fork warnings can be faked or missed

Any member, even a viewer through the inbox, can put a wrong `logHead` in an envelope and make every
reader report a fork. A real fork after a rotation shows up as `decrypt-failed` instead, because the
two sides hold different keys and decryption runs first (`acceptance.ts:122-133`). **Fix:** name the
author in the warning, and treat a commitment or decryption mismatch at a known epoch as a possible
fork.

### F14. The new phone accepts a master key from anyone who saw its code

`openDeviceLink` (`device-link.ts:154`) cannot tell who sealed the box. Someone who photographs the
code can answer first with their own account, and the user then types family data into the attacker's
account. **Fix:** after linking, the new phone shows the account name and safety code and asks "Is
this you?".

### F15. Rotation recipients are the caller's job

`view.recipients(scope)` describes the log **before** the change, so each caller must remove the
removed or demoted member by hand. `rotateTreeKey` (`tree-keys.ts:330`) accepts any list, including
viewers for the details key. One missed filter gives a removed member the new key. **Fix:** one helper
that takes the view and the pending changes and returns both rotations and their log entries.

---

## Notes

- **N1.** `device revoked` does not stop a device that held the identity keys: it certifies a new
  device id and writes again (shown). Every signed-in device holds them. `crypto-design.md` §11 says
  to replace the identity if the phone may have been unlocked. The app should never offer revocation
  alone as protection against a thief.
- **N2. Leftovers for WP-08 and WP-14.** The contract has no endpoint for master key rotation or
  device pairing. `SocialRecoveryConfig` accepts the same trustee three times, so the Worker must
  check. Invite creation cannot ask for the owner role. `checkEnvelopePush` rejects every `vault`
  push, so the vault object needs its own check. `threat-model.md:43` still says invites are
  owner-only. `InviteKeys.dispose` does not wipe `proof`. The D1 changes exist only in
  `data-schema.md`; `apps/api` has only the first migration.
- **N3. What holds up.** `VerifiedIdentity` cannot be built or imitated from outside the package. The
  log's chain, signatures, tree binding, owner-only rule and every anchor works, including both
  holes closed in `82a1755`. Keyring and tree key commitments are enforced. Safety codes are about 99
  bits, request words 66, check words 88. A server **alone** cannot forge a recovery. The details key
  is separate and enforced by kind, scope and recipients.

---

## Review 1's fix status

"Confirmed" means the code does what the status says and a test failed when I reverted it.

| Finding | Claimed | This review | Comment |
|---|---|---|---|
| H1 forged recovery | Fixed | **Partly** | Reverts caught. Each of the two identity checks covers for the other. One trustee plus the server still forges (F3) |
| H2 short values | Fixed | **Confirmed** | |
| H3 keys from the server | Fixed | **Partly** | Directory gone and types enforced. Identities are not scoped to a tree (F6) |
| H4 membership log | Fixed | **Partly** | Format, replay and anchors work. Cutoffs are too weak (F1), editor invites impossible (F8), test gaps (F9) |
| H5 envelope acceptance | Fixed | **Disputed** | A removed member can still rewrite their history (F1) |
| H6 device-link phishing | Fixed, UX spec-only | **Confirmed** | See F14 |
| M1 account creation | Fixed | **Confirmed** | |
| M2 `authKey` | Fixed | **Confirmed** | Login endpoint untested (F9) |
| M3 guessing limits | Spec-only | **Confirmed** | |
| M4 recovery and passkey gaps | Fixed | **Confirmed** for the contract | The migration is still to be written |
| M5 replay | Fixed | **Confirmed** | |
| M6 snapshots, client ids | Fixed, snapshots spec-only | **Partly** | Registry works. The snapshot spec is harmful (F2) |
| M7 photos | Fixed | **Confirmed** | |
| M8 master key rotation | Fixed | **Disputed** | Does not revoke access without a new identity (F5), and a new identity breaks things (F4) |
| M9 weak passwords | Fixed | **Confirmed** | |
| M10 field privacy | Fixed, split spec-only | **Confirmed** | See F15 |
| L1 WASM memory | Fixed | **Confirmed** | |
| L2 old key bundle | Fixed | **Confirmed** | |
| L3 API hazards | Fixed | **Confirmed** | I reverted only the secret copy; the other two have tests |
| L4 one bad share | Fixed | **Confirmed** | |
| L5 invite links | Spec-only | **Confirmed** | |
| L6 socket `Origin` | Spec-only | **Confirmed** | |
| L7 tamper tests | Fixed | **Partly** | See F9 |
| L8 backups | Spec-only | **Confirmed** | |
| N1 Shamir | Fixed | **Confirmed** | Pinned at 0.0.4 |
| N2 Argon2id on phones | Deferred | **Confirmed** | |
| N3 | No action | **Confirmed** | |
| Mutation pass: two survivors | — | **Disputed** | More survive (F9) |
| Open 1: editor invites | Open | **Confirmed** | Now required by brief 30 (F8) |
| Open 2: own lost device | Open | **Confirmed** | |
| Open 3: late cutoff | Open | **Confirmed** | Also F7 |
| Open 4: old trustee set | Open | **Confirmed** | Wider than trustees (F5) |

---

## Must fix before building on it

**Before WP-06 (sync core)**

1. F1: chain envelopes and put the last hash in each cutoff.
2. F2: stop trusting counters and client-id owners from a snapshot.
3. F11: make sure the longer cutoffs fit.
4. F15: one helper that builds a rotation.

**Before WP-08 (auth and accounts)**

1. F4: certificate history, old identity kept until every tree has moved.
2. F5: decide when identity keys are replaced.
3. F6: scope verified identities; check the reader's own keys in the log.
4. F8: decide the editor-invite format, since it changes the invite payload and the log anchor.
5. F10: share generation number and cancel rule.
6. F14: confirm the account on the new phone.

**Before WP-09 (sync Durable Object)**

1. F1: check `prevHash` on push.
2. F2: prune only behind an owner's snapshot.
3. F4: verify log appends against the log's identity.
4. F7: make the rotation atomic with push acceptance.

**Also:** F3 before WP-11 or any recovery screen; F8 before WP-14; F9 with whichever change touches
those rules next.

---

## Fix status

Added by the implementer. **These fixes have not been independently re-reviewed.** The text above is
unchanged.

**Fixed** means code with tests in `@tawi/crypto` or `@tawi/api-contract`. **Spec-only** means the
design docs say what to build and no code enforces it yet. **Deferred to WP-xx** names the work left
for that package. A revert pass undid 91 of the new guards one at a time in a scratch copy; each now
makes a test fail.

| Finding | Status | Commit | What is left |
|---|---|---|---|
| F1 rewriting after removal | Fixed | `9a44a5f`, `91c2ef8` | The Durable Object's `prevHash` check exists as `checkEnvelopePush`; deferred to WP-09 to call it. WP-06 persists chain positions and rebuilds on `broken-chain` or a conflict |
| F2 snapshot trust and pruning | Fixed in `@tawi/crypto`; pruning is a helper | `9a44a5f` | WP-06 supplies `startingClientIds`; WP-09 calls `prunableUpdates` |
| F3 one lying helper | Fixed | `6f4ac85` | WP-11: the "second helper" and "old trees missing, stop" screens |
| F4 identity replacement | Fixed in `@tawi/crypto` | `80cc90e`, `eded5ee` | WP-08 stores certificate and identity history; WP-09 calls `checkLogAppend` and refuses `uncertified` pushes |
| F5 master key alone | Fixed | `80cc90e`, `e50cd7e` | WP-08, WP-11: screens never present hygiene rotation or device revocation as shutting someone out |
| F6 scoped identities | Fixed | `80cc90e`, `e50cd7e` | WP-08, WP-14: show `identityChanges` and ask to compare safety codes |
| F7 push during a rotation | Spec-only, with helpers | `9a44a5f`, `eded5ee` | Deferred to WP-09: the Durable Object sequence in data-schema §2.4.1 |
| F8 editor invites | Fixed in `@tawi/crypto` | `80cc90e`, `b1be888` | Deferred to WP-14: endpoints, inbox item, screens, revoking a removed member's invites |
| F9 tests that passed anyway | Fixed | `6f4ac85` | |
| F10 share sets and cancel rule | Fixed (numbered sets, cancel rule as a helper) | `80cc90e` | WP-08: server stores generations and cancellations, and the request limits of data-schema §4 |
| F11 large rotation | Fixed | `9a44a5f` | |
| F12 forks anchors do not stop | `created-by-me` takes a head; the rest documented | `80cc90e` | WP-14 revokes invites. The two server-assisted rollbacks remain accepted limits |
| F13 fork warnings | Fixed (the error names the author) | `e50cd7e` | WP-06: the warning text |
| F14 new phone's account | Fixed | `80cc90e`, `91c2ef8` | WP-08: the "Is this you?" screen and the pairing endpoints |
| F15 rotation recipients | Fixed | `9a44a5f` | |
| N1 revocation and thieves | Documented | `80cc90e` | |
| N2 leftovers | Partly | `80cc90e`, `eded5ee` | Contract stubs, vault push check, distinct trustees, `dispose` done. An invite still cannot ask for the owner role; D1 migrations are WP-08's |
| N3 | No action | | |

### One departure from the review

F2 suggested seeding client-id owners from owner-signed snapshots. The fix round's instruction was
stricter: **nothing** is taken from any snapshot. An update owns the client ids it starts, and a
reader who began from a snapshot owns no earlier id. The cost: such a reader does not notice a
current editor writing under another member's earlier id, which older readers refuse.

### Limits that remain

- Two false identity checks that agree, plus the server, can still forge a recovery (F3).
- A newcomer trusts whoever invited them to name the right tree (F8).
- A busy tree can make a rotation's `seenSeq` check fail repeatedly; WP-09 may add a short hold.
- `checkLogAppend` does not repeat every replay rule, so an owner can append an entry that every
  reader then refuses.
- The sync package must verify that every Yjs struct of an update carries a listed client id and
  report started ids truthfully (WP-06); this package cannot parse updates.

### Changes to formats and the API contract

**Envelope and log formats (WP-06, WP-09).** Version bytes are unchanged, since nothing has shipped.

- Envelope header gains `prevHash[32]` after `counter`; zeros exactly when `counter` is 1. Hash:
  SHA-512 of the label and the envelope, cut to 32 bytes (`envelopeHash`, `envelopeDigest`).
- Cutoffs gain the envelope hash (73 bytes each); a log entry is at most 320 KiB.
- `sealEnvelope` takes `after` (a chain position), not `counter`.
- `ReplayGuard` state is new; `advanceTo` is gone (`startFromSnapshot`, `skipTo`, `conflicts`).
- `openTreeEnvelope` takes `certificates` (a list), `startingClientIds` and `confirmed`, and can
  hold with `unconfirmed`.
- `planRotation` replaces `rotateTreeKey` in the public API.
- Push rejections gain `chain`, `rotating`, `uncertified`; the vault uses `checkVaultPush`.

**Other formats (WP-08, WP-11, WP-14).**

- Key bundle holds the current identity, replaced ones and retired public keys.
- Join invites carry the inviter's log head; new format `10`, the invite attestation.
- Recovery share records gain `generation`; device link boxes gain `accountName`; new derivation
  `linkprof` (`deviceLinkProof`).
- `replayMembershipLog` takes `me`; the `invite` and `created-by-me` anchors changed shape.
- `rotateMasterKey` takes the opened bundle and a reason; `combineRecoveryShares` takes
  `identityChecks`; `openDeviceLink` returns a pending link to confirm.

**API contract.**

| Change | For |
|---|---|
| `LogEntry` up to 320 KiB; JSON bodies up to 1 MiB | WP-08, WP-09 |
| `RotateKey.seenSeq` (required); rotation runs through the Durable Object | WP-09 |
| `PUT /api/accounts/me/master-key`; still needs a re-authentication field | WP-08 |
| `POST /api/devices/:deviceId/certificates`; `GET /api/trees/:treeId/devices` returns `identityPk`, several per device | WP-08 |
| `POST /api/devices/pairings`, `…/pairings/:requestId`, `…/pairings/:requestId/collect` (proof required) | WP-08 |
| `SocialRecoveryConfig.generation`; each trustee once; cancelling takes a device or two trustees | WP-08, WP-11 |
| `GET /api/invites/:inviteId/redemptions`; editors create invites, owners decide | WP-14 |

# Crypto review 3: the fixes to review 2

Reviewed: `main` at `d43ee31` on 2026-11-29. The fixes are commits `9a44a5f` to `d43ee31`.
Independent review, no code changed.

## Verdict

**The round-2 fixes are real, and WP-06, WP-08 and WP-09 can build on the byte formats.** One high
and six medium findings remain. None of them needs a format change. They need changes to the server
rules, the API contract and a few functions in `@tawi/crypto`.

The high finding: if a key rotation leaves out one device's stream, new devices silently refuse
everything that device wrote in the closed epoch, no existing device is told, and the Durable Object
is specified to delete those envelopes.

**Count:** 0 critical, 1 high, 6 medium, 6 low, 3 notes.

### How I checked

- Read the changed source, the contract diff and the design, schema, threat-model and workflow
  diffs. I did not re-read the byte parsers in `wire.ts`/`codec.ts`, `FORMATS.md`, or the test
  vectors.
- Ran the tests in a scratch worktree: 281 crypto tests and 13 contract tests pass.
- Reverted 59 round-2 guards one at a time (vector tests excluded). 54 made a test fail; 5 did not
  (L2).
- Wrote proof-of-concept tests. "**Shown**" means a test ran the problem against the current code.
  "**By reading**" means I did not run it.

---

## High

### H1. A rotation that omits a stream erases it, and nobody is told (shown)

**Where:** `packages/crypto/src/server-rules.ts:10-38` (`checkRotation`), `envelope.ts:332-344`
(`conflicts`), `tree-rotation.ts:131-133`, `docs/architecture/data-schema.md:264` (§2.4.1 step 6).

`planRotation` makes cutoffs only from streams in the owner's `ReplayGuard`. `checkRotation` checks
that each cutoff given is real. It does not check that every stream written in the closing epoch has
one. `conflicts` walks only the cutoffs that exist.

**Attack (malicious server).** Njeri is an editor. The server never gives Njeri's envelopes to the
owner. The owner removes someone else, and the rotation has no cutoff for Njeri.

- Every new or reinstalled device refuses all of Njeri's work in that epoch ("written after the key
  was retired").
- Existing devices keep it. `conflicts` returns `[]`, so nobody is warned, and the family's copies
  disagree for good.
- Epochs change only on removals, demotions, revocations and identity changes, so one epoch can
  hold the tree's whole history.

**The same loss without an attacker.** The owner's guard lacks a stream because of an unresolved
hold, a bug, or a new owner device that was not sent a head envelope. `seenSeq` still matches,
because the owner "processed" the envelope. The Durable Object then **deletes** it.

**Fix.**

1. `checkRotation` takes the streams that have an envelope in the closing epoch. The request must
   give each one a cutoff, or name it in an explicit `dropped` list that the owner's screen shows.
   Requiring a cutoff alone would let a member block their own removal with an unreadable envelope.
2. The Durable Object moves cut-off envelopes to a quarantine table instead of deleting them.
3. `conflicts` also reports a stream the reader accepted in a closed epoch for which that epoch has
   no cutoff.
4. WP-06 warns, and does not silently skip, when a refused closed-epoch envelope comes from someone
   who stayed a member.

Fixes 1 and 2 cannot stop a malicious server. Fix 3 lets existing devices catch it.

---

## Medium

### M1. Any member can silence another by certifying that member's device (shown)

**Where:** `acceptance.ts:150-175` (`signingDevice`), `data-schema.md:640`, `api.ts` `certify`.

**Attack.** Juma, a viewer, reads Njeri's device id and device public key from
`GET /trees/:id/devices`. Juma signs a certificate for that device **under Juma's own identity** and
posts it to `POST /devices/:deviceId/certificates`. The spec says the server accepts it if it names
"a registered, unrevoked device". It does not say the device must be Juma's.

`signingDevice` picks the first certificate whose device key verifies the envelope. If Juma's comes
first, every reader refuses Njeri's envelopes (`unauthorised`, because Juma is a viewer; an editor
would cause `wrong-context`). The stream jams. Whether it works depends on the order the server
returns certificates, so two devices can also disagree.

**Fix.**

- Server (WP-08): accept a certificate only for a device of the signed-in account. Refuse a device
  public key that another account has registered.
- Client (before WP-06): when several accounts certify the signing key, choose the one that the
  decrypted `authorAccountId` names, then check its role. The order must not matter.

### M2. One wrong identity entry locks a member out of a tree for good (shown)

**Where:** `membership.ts:444-446`. Round 2 added this check (F6).

Replay fails with `mismatch` if the log **ever** recorded keys that are not the reader's. A later
correct entry does not help, and the log cannot be edited. The victim can be the tree's creator.

**Attack (scammer, no server help).** A scammer on a video call shows an owner "Wanjiru's new code":
Wanjiru's account id with the scammer's keys. The owner scans it, and the app appends
`identity changed`. Wanjiru can never open the tree again, even after the owner corrects the entry.
A malicious co-owner can do the same, and so can a client that shows a new QR code before the server
has saved the new key bundle.

**Fix.** Refuse the tree only while the keys recorded **now** are not the reader's. Report earlier
wrong entries in the view (who recorded them, which epochs), warn loudly, and do not show envelopes
from those epochs as the reader's own. WP-08 must not show a new identity QR until the server has
saved the bundle.

### M3. The server accepts a log entry that makes the whole log unreadable (shown)

**Where:** `wire.ts:192-292` (`logState`, `checkLogAppend`), `data-schema.md:641`.

`checkLogAppend` checks position, chain, owner and revocation, and none of the replay rules. An owner
adds someone who is already a member: the server accepts it, and every replay then fails with
`bad-log`. The log is append-only, so a new device can never open the tree again.

A double tap on "Approve", a stale screen or a client bug is enough. The implementer listed this as a
known gap. It is not acceptable for real families.

**Fix (before WP-08).** Move replay's state machine into the pure module that `wire.ts` exports; only
the signature checks need libsodium. `replayMembershipLog` and the Worker use the same function, and
the Worker applies it to a whole batch before storing any of it.

### M4. The owner's snapshot behind a pruned range can be thrown away (by reading)

**Where:** `data-schema.md:279-280`, `server-rules.ts:74-101`.

The Durable Object deletes updates behind an owner's snapshot, but keeps only "the last three
snapshots". Nothing says it keeps **that** owner snapshot.

**Attack.** An owner snapshots. A month later the server prunes. An editor then writes three
snapshots that leave out a branch. The owner's snapshot is deleted. New devices see only the editor's
version, and the originals are gone. This defeats the purpose of review 2's F2. Even while the
owner's snapshot survives, a new device that loads the **latest** snapshot never reads it.

**Fix (before WP-09).** Keep the newest owner snapshot of each kind until a later owner snapshot
replaces it as the pruning bound. A new device starts from that snapshot and applies the updates
after it; it does not start from an editor's snapshot that covers more.

### M5. A stolen session can destroy an account (by reading; listed gap)

**Where:** `api.ts:134-142`, `data-schema.md:639`.

`PUT /accounts/me/master-key` needs only a session. Whoever rides one (injected script, an unlocked
borrowed phone) can send a new bundle and wraps made of anything. The server deletes the old wraps
and ends the other sessions. The attacker never needs the master key, and the owner loses the
account. `configureSocial` can likewise replace the helper set with junk.

**Fix (in the WP-08 contract).** Require both: a fresh passkey assertion, password `authKey` or kit
`authKey`; and a signature by the **current identity key** over the whole new request, which the
server verifies. Do the same for `configureSocial`. Email the owner after either.

### M6. Replacing identity keys breaks helper recovery and often cannot be recorded (partly shown)

**Where:** `social-recovery.ts:222-228`, `:248-263`, `membership.ts:344-361`
(`retireMovedIdentities`), `verified-identity.ts:79-92`.

Brief 31 makes identity replacement the answer to five common events. Three things follow:

1. **Helpers drop out silently.** A share is sealed to the helper's box key. A helper who replaced
   their phone and retired the old identity cannot open it (shown: `decrypt-failed`).
   `retireMovedIdentities` looks only at trees, not at held shares.
2. **The owner's new set is not accepted by itself.** After the owner replaces their identity, each
   helper must confirm the new keys (QR scan or safety code) before `acceptRecoveryShare` takes the
   new share. No endpoint tells the owner who has done it. An owner can believe five helpers are
   ready when none is.
3. **Distant relatives cannot record the change.** `confirmSafetyCode` needs an identity that already
   holds the new keys. Unless another tree's log supplies one, only a QR scan does. Until an owner
   scans it, a thief with the old identity keeps access to that tree. A diaspora family may wait
   months, or scan over video, which is the scam in M2.

Also, `retireMovedIdentities` trusts its caller to list every tree. If the server omits one, the
client drops a secret it still needs.

**Fix.** For the pilot, leave out trusted-relative recovery (see below). If it stays: helpers post a
signed acceptance, the app shows "2 of 5 helpers ready", and identities are not retired while a held
share needs them. For distant relatives, use **remove and invite again**: the invite's binding MAC
authenticates the new keys at any distance, and replay already accepts it. Keep the list of trees in
the vault before retiring anything.

---

## Low

### L1. A returning phone meets a gap after pruning (shown)

`startFromSnapshot` lets only a stream with **no** position begin anywhere (`envelope.ts:301-304`). A
phone that was offline while updates were pruned has positions, so the next envelope is a `gap`. The
way out is `skipTo`, whose comment says to use it only after warning the person that edits are lost
(`:317-319`); here they are in the snapshot. In the other direction, after any snapshot load, a
stream the reader has never seen may begin anywhere **for good**, so a server can drop a new device's
first envelopes without a gap.

**Fix (WP-06).** Say when a snapshot load may call `skipTo` without warning, and limit "begin
anywhere" to that load. Not pruning in the pilot removes both.

### L2. Five guards have no test that fails (shown)

| Guard | Why it matters |
|---|---|
| `envelope.ts:341` `conflicts`: accepted past the cutoff | The only way a reader notices a server that cut a stream short at a rotation |
| `envelope.ts:302` snapshot start needs `last.counter === 0` | Without it a snapshot-started reader accepts any gap in any known update stream |
| `device-link.ts:239-240` `reject()` wipes the keys | Hygiene |
| `tree-rotation.ts` `planRotation`: epoch comparison | Redundant with the commitment check |
| `tree-rotation.ts` `planRotation`: new certificate is the signer's | Replay would refuse the result anyway |

Add tests for the first two before WP-06.

### L3. Old and new devices can disagree about client ids (by reading)

A reader who started from a snapshot owns no earlier Yjs client id (`acceptance.ts:22-27`). A current
editor who writes under another member's old id is refused by older devices and accepted by newer
ones. The refused update still counts toward the cutoff. This takes a hostile current editor, so it
is acceptable for the pilot. WP-06 should show the owner the refusal, naming the editor. WP-06 must
also persist the `ReplayGuard` when `openTreeEnvelope` throws after accepting the counter.

### L4. A member being removed can delay the removal (by reading)

Each push by anyone changes `lastSeq`, so a removed member who keeps pushing makes `checkRotation`
fail every time. **Fix (WP-09):** the Durable Object first holds pushes from the people and devices
the rotation names, or accepts a short owner hold, then compares `seenSeq`.

### L5. Invite attestations are loosely tied (by reading)

`capped` (`invite-attestation.ts:79-96`) does not tie an attestation to a pending redemption, so an
old one for a since-removed person is offered again. The safety code protects the owner only if they
hear it **from the newcomer**, not relayed by the editor. **Fix (WP-14):** show only attestations
with a pending redemption, and word the screen "Call Brian and ask for the code".

### L6. The threat model promises more than the code gives (by reading)

`threat-model.md:66` says a removed member cannot write anything others accept. A device that the
server keeps from seeing the rotation still accepts the removed editor's new envelopes, because its
log says they are an editor. The reader learns of it when the rotation arrives (`conflicts`, L2's
untested branch). Say so.

---

## Notes

- **N1.** Both helpers send byte-identical check codes, so one message pasted twice passes the
  "two helpers" rule (shown). Only the screen can ask for a second call.
- **N2.** Two doc mismatches. `crypto-design.md:105` certifies a new phone with the current identity
  only; it must certify under every identity still in use, or pushes are `uncertified`.
  `crypto-design.md:295` applies the share set in the same transaction as the rotation; the contract
  does it in a separate `configureSocial` call.
- **N3. What holds up.** Closed epochs cannot be rewritten. The invite anchor, the editor-invite
  caps, identity scoping, share-set numbering, the two-trustee cancel rule and the "reason decides"
  master key rotation behave as designed, and their tests fail when the guards are removed. By
  reading: snapshots feed no acceptance state, and the pairing proof is sound. Certificate history
  works apart from M1.

---

## Walk-throughs

### (a) Malicious server

| Flow | It cannot | It can |
|---|---|---|
| Join | Read the link secret, swap keys, hand the newcomer a tree of its own | Delay or withhold |
| Edit | Read or forge | Withhold; show one device an old state; drop the start of a new stream for snapshot-started readers (L1); order certificates so M1 succeeds |
| Removal, rotation | Add members, forge cutoffs | Erase a stream at a rotation (H1); hide the rotation from one reader (L6) |
| Recovery | Forge alone | Forge with two false check codes reaching the person; serve an old wrap and bundle to a new device |
| Add a phone | Swap the phone's key (never sent to it) | Deny |

It can also serve modified JavaScript, which remains the largest risk.

### (b) Removed editor with the server's help

- **Join:** their pending invites are revoked only by the server. They still cannot add anyone,
  because only owners sign entries.
- **Edit:** cannot rewrite closed epochs. Can feed new edits to a device kept from the rotation (L6).
- **Removal:** can stall it by pushing (L4). Reads whatever an offline relative later pushes under
  the old key, even though honest servers refuse it.
- **Recovery:** if they were also a helper, their one old share opens nothing. Three old helpers
  with the server's old copies could open the old master key and identity, which still work in trees
  that have not recorded the new identity (M6).
- **Add a phone:** no new power.

### (c) One malicious trustee

- **Join, edit, removal:** being a trustee gives nothing.
- **Recovery:** cannot read the account, forge share records, block a recovery (3 of 5 and two
  cancels) or release early. Can withhold, cancel alone to no effect, or send a false check code,
  which needs the server plus a second false code (N1).
- **As a social engineer:** holding one share, they ring two other helpers ("Grandma lost her phone,
  here are her six words"). If both type the words, only the delay and Grandma noticing a notice
  stand between them and the whole account. With elders who have no email, this is the likeliest
  total takeover.
- **Add a phone:** no new power.

### (d) Scammer targeting an elder

- **Join:** sends a link to their own tree under a relative's name; the elder types family details
  into it. Cryptography cannot stop this. Show "You do not know this person" and the safety code.
- **Edit:** nothing without membership.
- **Removal:** persuades an owner to scan a "new code" and locks a relative out (M2).
- **Recovery:** poses as the elder to helpers, or asks the elder, as someone's helper, to type six
  words.
- **Add a phone:** gets the elder to scan the scammer's code and confirm with a fingerprint, or
  answers the elder's own code first with an account named after them. The screens in workflows §11
  are the only defence.

---

## The gaps the fix round listed

| Gap | Assessment |
|---|---|
| `PUT /accounts/me/master-key` needs only a session | **Must fix** in WP-08 (M5) |
| Forged recovery with two false check codes and the server | **Acceptable** residual if the feature ships with the screens in workflows §9. I would not ship the feature in the pilot |
| A newcomer trusts the inviter to name the right tree | **Acceptable.** Inherent in invites. WP-14 shows the inviter's safety code and warns about unknown people |
| A busy tree can keep failing `seenSeq` | **Acceptable** for family-sized traffic, except a member delaying their own removal (L4, WP-09) |
| `checkLogAppend` does not repeat every replay rule | **Must fix** (M3). It can permanently break a tree by accident |
| WP-06 must verify Yjs structs' client ids | **Must be done in WP-06**, with a test. Until then the client-id check trusts the author's own list |
| An invite cannot ask for the owner role | **Acceptable.** Admit as editor, then promote. No security effect |

---

## Round 2's fix status

"Confirmed" means the code does what the status says and the guards I reverted made a test fail.

| Finding | Claimed | This review | Comment |
|---|---|---|---|
| F1 rewriting after removal | Fixed | **Confirmed** | Rewriting is stopped. Omitting a whole stream is not (H1); one detection branch untested (L2) |
| F2 snapshot trust and pruning | Fixed; pruning a helper | **Partly** | Acceptance state is safe. Retention loses the owner's snapshot (M4) |
| F3 one lying helper | Fixed | **Confirmed** | Relies on the screen (N1) |
| F4 identity replacement | Fixed in crypto | **Partly** | History works. Certificate squatting (M1) |
| F5 master key alone | Fixed | **Confirmed** | Consequences in M6 |
| F6 scoped identities | Fixed | **Partly** | Scoping confirmed. The reader-key check causes permanent lockout (M2) |
| F7 push during a rotation | Spec-only, helpers | **Partly** | `checkRotation` misses omitted streams (H1) |
| F8 editor invites | Fixed in crypto | **Confirmed** | 11 reverts caught. See L5 |
| F9 tests that passed anyway | Fixed | **Confirmed** | The five reverts I tried were caught |
| F10 share sets, cancel rule | Fixed | **Confirmed** | See M6 |
| F11 large rotation | Fixed | **Confirmed** by reading | Not reverted |
| F12 forks anchors do not stop | Head added; rest documented | **Confirmed** by reading | Not reverted |
| F13 fork warnings | Fixed | **Confirmed** | |
| F14 new phone's account | Fixed | **Confirmed** | `reject()` wiping untested |
| F15 rotation recipients | Fixed | **Confirmed** | Two surviving checks are redundant |
| N1 revocation and thieves | Documented | **Confirmed** | |
| N2 leftovers | Partly | **Confirmed** | Contract tests pass |
| "Each of 91 new guards makes a test fail" | — | **Disputed** for completeness | 5 of the 59 I reverted survive (L2) |

---

## Should the MVP be simpler?

**Yes.** The primitives are sound. The risk is now in how many states the system has: epochs,
cutoffs, chains, snapshots, identity history, share generations and two invite paths, all of which
WP-06, WP-08, WP-09, WP-11 and WP-14 must each get right. Three rounds have found new faults mostly
where these features meet.

**Keep for the pilot**

- **Two owners.** Do not drop to one: a pilot family is far likelier to lose a phone than to have a
  hostile co-owner, and a sole owner's loss takes the tree with it.
- **Editors.** Relatives adding their own branches is the product, and the chain machinery is built.
- Passkey, printed kit, add-a-phone by QR, backup file.

**Defer until after the pilot** (the first two reverse briefs 20 and 30, so the user decides)

1. **Trusted-relative recovery.** It is the largest scam surface for elders, and it decays silently
   (M6). Two owners, the kit, a second phone and backups cover the pilot.
2. **Editor invites.** An editor asks an owner to invite. The code can stay, unused.
3. **Update pruning.** Keep every update. Pilot trees are small, and this removes M4 and L1 and
   most reliance on snapshots. It holds only if WP-06 sends small updates: the brief (added after
   `d43ee31`) records that the app now rewrites the whole tree document on every change. Fix that
   first, then measure load time on a low-end phone.
4. **View links.**
5. **In-place identity change.** Remove and invite again.

View-only sharing would remove more (most of H1, L3 and snapshot trust), but it would make owners
type everyone's knowledge in. I would not do that.

---

## Recommendation

**Start WP-06, WP-08 and WP-09. The formats are ready.** Do one small fix round first or alongside,
and finish each item before the package that depends on it.

| Before | Fix |
|---|---|
| WP-06 relies on acceptance | H1 part 3 (`conflicts`), M1 client rule, M2, tests for L2's first two guards |
| WP-06 design | Decide on pruning (L1, M4) |
| WP-08 | M3, M5, M1 server rule; decide whether trusted-relative recovery is in the pilot |
| WP-09 | H1 parts 1 and 2, M3 in the Worker, M4 (unless nothing is pruned), L4 |
| WP-11, WP-14 | M6, L5, N1 |

A fourth full review is not needed. A short check of the H1, M1, M2 and M3 changes is, because each
changes what clients accept or what the server stores.

---

## Fix status

Fixed on branch `crypto-review-3-fixes`, under the pilot scope (brief 32). Not reviewed
independently yet; this review asks for a short check of H1, M1, M2 and M3.

"**Code and test**" means the behaviour exists now. "**Rule and test**" means a pure function in
`@tawi/crypto`, the API contract and the spec exist, but the Worker or Durable Object that must call
it is not built yet. Each guard was reverted one at a time in a scratch worktree: all 62 reverts
made a test fail.

| Finding | Status | What changed |
|---|---|---|
| H1 `conflicts` and warnings | Code and test | `ReplayGuard` keeps the last envelope of every epoch, so `conflicts` reports streams a rotation left out or cut short, also after the stream went on. A refused closed-epoch envelope names its author |
| H1 server rules | Rule and test (WP-09) | `checkRotation` needs a cutoff at the end of every stream of the closing epoch, or its name in `dropped` (`RotateKey.dropped`, `OmittedStreams`). Nothing is deleted: cut-off envelopes are marked |
| M1 client | Code and test | With several accounts certifying the signing key, the encrypted author picks; certificate order does not matter |
| M1 server | Rule, migration and test (WP-08) | `checkDeviceRegistration`; unique index on `devices.sign_pk` (`0002`) |
| M2 | Code and test | Only keys recorded **now** can refuse the reader; earlier ones are reported (`foreignKeyRecords`, `isNotMine`, verdict `notMine`). A `created-by-me` log must hold the reader's keys in entry 0. In the pilot, readers and server refuse `identity changed`; remove and invite again |
| M3 | Code and test; Worker call is WP-08/WP-09 | One state machine (`log-state.ts`) for readers and `checkLogAppend`, which now takes all the entries of a request |
| M4 | Moot in the pilot | Nothing is pruned. data-schema §2.6 says what to fix before pruning returns |
| M5 | Contract, rule and test (WP-08 verifies) | `PUT /accounts/me/master-key` requires `proof` (passkey, password or kit) and `identitySignature` (`signMasterKeyRotation`) |
| M6 | Deferred | Trusted-relative recovery is not routed. Notes under WP-11 in the roadmap |
| L1 | Moot in the pilot | No pruning, so no client calls `startFromSnapshot`. Fix before pruning returns |
| L2 | Tests | All five unguarded checks have a test |
| L3 | Spec (WP-06) | Persist the `ReplayGuard` when opening throws; show the refusal naming the editor |
| L4 | Rule and test (WP-09) | `rotationHolds` and `heldByRotation`; `checkEnvelopePush` answers `held` |
| L5 | Deferred | Editor invites are off (`mayCreateInvite`: owners only). Note under WP-14 |
| L6 | Documented | threat-model.md |
| N1 | Deferred | Note under WP-11 |
| N2 | Documented | crypto-design §3.4 and §9.1 |

**Pilot gating.** Trusted-relative recovery routes answer 404 (`SocialRecoveryApi` is not part of
`Api`). A view link is refused as a bad request. Editor invites: the invite endpoints are still 501
stubs, and WP-14 must apply `mayCreateInvite`. `identity changed` is refused by readers and by
`checkLogAppend`. Replacing an **account's** keys stays possible (`PUT /accounts/me/master-key` and
`devices/:id/certificates`), because removing and inviting someone again is only useful with new
keys.

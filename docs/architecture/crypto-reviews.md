# Crypto reviews, rounds 1 to 3

`@tawi/crypto` and the protocols around it were reviewed three times on 2026-11-29. Each round
reviewed the previous round's fixes, and each was independent: the reviewer changed no code, then
the implementer fixed the findings with tests. The design is `crypto-design.md`, the byte formats
are `packages/crypto/FORMATS.md`, and the code is `packages/crypto`.

This file keeps the verdicts, the finding list that code comments cite (`H1`, `M3`, `F7` …), and
what is still open. The full reviews — with evidence, reproductions and per-item fix tables — are
in git history; they were folded together on 2026-12-01 (the commit that removed
`crypto-review-1.md`, `-2.md` and `-3.md`).

## Round 1 — `main` at `4e503fb`

**Verdict: the primitives and byte formats are sound; the protocols around them are not ready for
WP-08, WP-09 or WP-11.** 6 high, 10 medium, 8 low, 3 notes.

| ID | Finding |
| --- | --- |
| H1 | A server can forge a whole trusted-relative recovery |
| H2 | Two comparison values are short enough to forge |
| H3 | Public keys and recipient lists can come straight from the server |
| H4 | The membership log is undefined, and the API cannot carry it |
| H5 | Callers of `openEnvelope` cannot do the checks it leaves them |
| H6 | A victim can be talked into scanning an attacker's "add device" code |
| M1 | Account creation cannot work with the current contract |
| M2 | `authVerifier` invites a pass-the-hash bug |
| M3 | Guessing limits are per IP only; the spoken code depends on them |
| M4 | Recovery and passkey flows have gaps in the contract and schema |
| M5 | Replay protection can lose data, and the kind check is optional |
| M6 | Snapshots, client ids and the log head are weaker than the specs assume |
| M7 | Photos are not tied to the editor who added them |
| M8 | The master key never changes |
| M9 | A weak password undoes the encryption |
| M10 | Field-level privacy cannot be enforced with one key per tree |
| L1 | libsodium.js leaves secrets in WASM memory |
| L2 | The server can serve an old key bundle |
| L3 | Small API hazards |
| L4 | One bad share breaks recovery |
| L5 | Handling of invite links |
| L6 | Cookie sessions on the sync socket need an Origin check |
| L7 | Tamper tests prove less than they seem |
| L8 | Backups |
| N1 | Adopt `shamir-secret-sharing` 0.0.4 rather than hand-rolled Shamir |
| N2 | Argon2id parameters need a low-end phone benchmark |
| N3 | What is sound, and what is not built |

## Round 2 — fixes for round 1, commits `204f153` to `82a1755`

**Verdict: a large improvement, but WP-06 should not build on the fixes yet.** Three findings
needed design changes and two of them changed byte formats, which was still cheap because nothing
had shipped.

| ID | Finding |
| --- | --- |
| F1 | A cutoff records a counter, not what was written |
| F2 | An editor's snapshot can silence another member |
| F3 | One trustee and the server can forge a recovery |
| F4 | Replacing identity keys does not work end to end |
| F5 | Rotating the master key alone locks nobody out |
| F6 | A "verified" identity is not tied to the tree that verified it |
| F7 | A push can slip in between the cutoff check and the rotation |
| F8 | Brief 30 cannot be built on the current log |
| F9 | Some tests pass for the wrong reason |
| F10 | Old share sets and trustee vetoes |
| F11 | A large rotation does not fit the API |
| F12 | Rollback and forks that anchors do not stop |
| F13 | Fork warnings can be faked or missed |
| F14 | The new phone accepts a master key from anyone who saw its code |
| F15 | Rotation recipients are the caller's job |

## Round 3 — fixes for round 2, commits `9a44a5f` to `d43ee31`

**Verdict: the round-2 fixes are real, and WP-06, WP-08 and WP-09 can build on the byte formats.**
One high and six medium findings remained, none of which needed a format change. Round 3 also
confirmed, by reverting each guard, that the round-2 fixes made tests fail; it disputed the claim
that every one of the 91 new guards was covered (five reverts survived, finding L2).

| ID | Finding | Status |
| --- | --- | --- |
| H1 | A rotation that omits a stream erases it, and nobody is told | Fixed; `conflicts` reports it |
| M1 | Any member can silence another by certifying that member's device | Fixed in client and server rules |
| M2 | One wrong identity entry locks a member out of a tree for good | Fixed; earlier keys are reported, not fatal |
| M3 | The server accepts a log entry that makes the whole log unreadable | Fixed; one state machine for readers and the server |
| M4 | The owner's snapshot behind a pruned range can be thrown away | Moot in the pilot, which prunes nothing |
| M5 | A stolen session can destroy an account | Fixed; master-key change needs proof |
| M6 | Replacing identity keys breaks helper recovery and often cannot be recorded | Deferred; trusted-relative recovery is not routed |
| L1 | A returning phone meets a gap after pruning | Moot in the pilot |
| L2 | Five guards have no test that fails | Tests added |
| L3 | Old and new devices can disagree about client ids | Spec'd for WP-06 |
| L4 | A member being removed can delay the removal | Rule and test in WP-09 |
| L5 | Invite attestations are loosely tied | Deferred; editor invites stay off |
| L6 | The threat model promises more than the code gives | Corrected in `threat-model.md` |

## What the reviews changed about scope

Round 3 asked whether the MVP should be simpler, and said yes: the primitives are sound, and the
risk is the number of states — epochs, cutoffs, chains, snapshots, identity history, share
generations and two invite paths — all of which WP-06, WP-08, WP-09, WP-11 and WP-14 must get
right. Three rounds found new faults mostly where those features meet.

Kept for the pilot: two owners per tree, editors, passkey, printed kit, add-a-phone by QR, backup
file. Deferred until after the pilot: trusted-relative recovery, editor invites, update pruning,
view links, in-place identity change. The pilot scope those decisions produce is stated at the top
of `threat-model.md`.

**Pilot gating.** Trusted-relative recovery routes answer 404 (`SocialRecoveryApi` is not part of
`Api`). A view link is refused as a bad request. Editor invites are owners-only (`mayCreateInvite`)
and the invite endpoints are stubs. `identity changed` is refused by readers and by
`checkLogAppend`. Replacing an account's keys stays possible, because removing and inviting
someone again is only useful with new keys.

A fourth full review was not needed; a short check of the H1, M1, M2 and M3 changes was.

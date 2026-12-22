# Crypto reviews, rounds 1 to 3

`@tawi/crypto` and its protocols were reviewed three times on 2026-11-29. Each round also reviewed the fixes of the round before. Code comments cite the finding IDs below (`H1`, `M3`, `F7` …); the full reviews are in git history before 2026-12-01 (`crypto-review-1.md`, `-2.md`, `-3.md`).

**Built since round 3, so not covered by it:** trusted-relative recovery at 2 of 3 (checklist in `trusted-recovery.md`), form links, the account vault, and approval of a join by an owner who did not make the invite. Still owed: a short check of the round-3 fixes (H1, M1, M2, M3), which no review has covered.

## Round 1

Verdict: the primitives and byte formats are sound; the protocols around them were not ready.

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
| N2 | Argon2id parameters need a low-end phone benchmark (still open) |
| N3 | What is sound, and what is not built |

## Round 2

Verdict: a large improvement, but three findings needed design changes.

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

## Round 3

Verdict: the round-2 fixes are real and the byte formats can be built on.

| ID | Finding | Status |
| --- | --- | --- |
| H1 | A rotation that omits a stream erases it, and nobody is told | Fixed; `conflicts` reports it |
| M1 | Any member can silence another by certifying that member's device | Fixed in client and server rules |
| M2 | One wrong identity entry locks a member out of a tree for good | Fixed; earlier keys are reported, not fatal |
| M3 | The server accepts a log entry that makes the whole log unreadable | Fixed; one state machine for readers and the server |
| M4 | The owner's snapshot behind a pruned range can be thrown away | **Fix before pruning is switched on** |
| M5 | A stolen session can destroy an account | Fixed; master-key change needs proof |
| M6 | Replacing identity keys breaks helper recovery and often cannot be recorded | **Open**: the app has no key-replacement flow |
| L1 | A returning phone meets a gap after pruning | **Fix before pruning is switched on** |
| L2 | Five guards have no test that fails | Tests added |
| L3 | Old and new devices can disagree about client ids | Specified for the sync engine |
| L4 | A member being removed can delay the removal | Fixed: the server holds their pushes first |
| L5 | Invite attestations are loosely tied | Deferred; editor invites stay off |
| L6 | The threat model promises more than the code gives | Corrected in `threat-model.md` |

Three rounds found new faults mostly where features meet: epochs, cutoffs, chains, snapshots, identity history, share generations. Editor invites, update pruning, view links and in-place identity change therefore stay off: the API and the readers refuse them (`mayCreateInvite`, `checkLogAppend`).

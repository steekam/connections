# Crypto design

How Tawi keeps a family readable only by its members, and which rules callers must keep. Byte layouts are in `packages/crypto/FORMATS.md`, which wins on anything it states. Code comments cite the section numbers here, so keep them. Finding ids such as H1 or F7 are listed in `crypto-reviews.md`.

## Decisions

1. **Identity keys belong to the account, signing keys to the device.** Each account has one Ed25519 and one X25519 key, shared across its devices through a random **user master key (UMK)**. Each device has its own Ed25519 key, certified by the identity key, which signs every update. So we wrap a tree key once per person, not per device.
2. **Two keys per tree per epoch:** the tree key for every member, and the **details key** only for members who may see living people's details (brief 29). Every removal, demotion and device revocation starts a new epoch.
3. **Unlock with a passkey first, a password second.**
4. **Recovery:** a printed page for everyone, a second phone by QR, and trusted relatives (built, switched off). Every shared tree has two owners, so losing one account never loses the tree.
5. **Invites use join mode:** the link carries a secret that authenticates both sides but no tree key, and an owner approves. View mode, where the link carries the key, is deferred (brief 32).
6. **No public key directory.** You learn a relative's key only from an invite link, a QR scan, a compared safety code or a verified membership log. Functions that seal a secret to someone else accept only a `VerifiedIdentity`, which only those sources can create, and one from a tree's log counts for that tree only. The endpoints that list people waiting to join return keys that count for nothing until §7 proves them.
7. **Same-person proposals** travel as ordinary inbox items, with no identifier that links the two trees (§8).
8. **Every tree is on the server from the start**, as a one-owner tree. To the server a private family and a shared family are the same kind of object (§14).
9. **The account vault** holds each tree's newest verified log head, so a recovered phone can open shared trees and still refuse a forked or shortened log (§6.1.1).

## 1. Primitives

All from libsodium: Argon2id, XChaCha20-Poly1305 with random nonces, secretstream for files, sealed boxes, Ed25519, X25519, BLAKE2b and HMAC-SHA-512-256. Signing and encryption keys are separate; we never convert one to the other. A sealed box does not say who made it, so every one is covered by a signature, a MAC or a check.

Argon2id exists only in the sumo build, which is large, so it loads on the unlock screen.

Secret sharing uses `shamir-secret-sharing` 0.0.4, pinned. Its two audits (Cure53 and Zellic, 2023) were short and neither covers 0.0.4 exactly; review 1 compared the source. An upgrade needs a fresh comparison.

**Keys live on the main thread**, not in a worker. Wiping them from memory is best effort, because libsodium.js keeps copies we cannot reach.

## 2. Key hierarchy

```
password ─Argon2id─┐
passkey PRF ───────┤
recovery page ─────┼─ each wraps → UMK ─┬─ key bundle: IK_sign, IK_box
trusted relatives ─┘                    ├─ K_vault       (account vault, form link records)
                                        └─ K_wrapLocal → K_local (this phone's stored data)

IK_sign ─certifies→ DK_sign (one per device) ─signs→ envelopes, log entries
IK_box  ←sealed─ TK_e (tree key) and DK_e (details key), per tree per epoch
TK_e, DK_e → subkeys for documents, inbox, same-person refs and the keyring
           → blob keys, stored sealed inside the documents
```

Each epoch's **keyring** holds every earlier epoch key, encrypted under the newest, so a new member can read history. A removed member already held the old keys: rotation protects only the future.

## 3. Account creation and unlock

### 3.1 Creating an account
The device makes the keys, sets up a passkey or password, makes the recovery page, and uploads only public keys, the sealed key bundle, wrapped UMKs and the device certificate. The key bundle has a version that only rises.

### 3.2 Passkey
- The PRF output wraps the UMK. The PRF salt is one fixed value for the app, because a passkey sign-in does not know the account before the assertion. The output still differs for each credential.
- The same assertion signs in to the server. Challenges are single use.
- If the platform has no PRF, sign-up offers a password.

### 3.3 Password
- Argon2id gives 64 bytes: half wraps the UMK, half is `authKey`, which the client sends. The server stores only HMAC-SHA-256 of it under a secret pepper, compares in constant time and does a dummy compare for unknown logins. A leaked database is therefore not enough to sign in.
- **The server never accepts the stored value in place of `authKey`.**
- For an unknown login it returns stable fake parameters, so nobody can test which addresses have accounts.
- Failed sign-ins count per account as well as per address.
- New passwords and backup passwords must pass `passwordWeakness`, and the app offers a five-word passphrase. **A weak password undoes the encryption.**
- Parameters: 64 MiB, 3 passes. Clients refuse anything weaker, so a server cannot lower them, and lowering them ourselves needs new clients everywhere.
- **Open: not measured on a low-end phone.** Expect 0.6–1.5 s on a mid-range Android. 256 MiB risked tab crashes on phones with 3–4 GB.
- **OPAQUE is deferred.** It would take `authKey` off the wire. Revisit when a vetted WASM library exists.

**Enrolment.** A sign-in cannot name a registered device, so it returns an enrolment session (10 minutes at most) that can do one thing: register one device. A revoked device id or key is refused.

### 3.4 Adding a phone by QR
1. The new phone shows a code with a one-time public key, valid for two minutes.
2. The old phone, unlocked and on its own "Add a new phone" screen, scans it with the live camera, warns that this gives the other phone the whole account, asks for the passkey or password again, then sends the sealed account through the server and shows its safety code.
3. The new phone asks **"Is this you?"** with the account name and safety code before it uses anything (F14: someone who photographed the code could answer first with their own account).
4. It certifies its new device key under every identity still in use. Otherwise trees that record an older identity would refuse its writing.

The server cannot swap the one-time key, because the old phone read it from the screen.

**Shared trees.** The link also carries the open shared family's id and newest verified log head. No tree key travels. The new phone replays the server's log against that head and refuses a fork. A phone that signs in by password, passkey or recovery page takes its heads from the account vault instead.

**The attack that needs no server (H6)** is persuading someone to scan the attacker's code. The code enforces the short life and refuses use elsewhere. The app must also keep the rules in `docs/product/workflows.md` §11.

### 3.5 App lock
Opening the app always asks for the passkey or password. "Lock Tawi" reloads the page, which drops the keys. **There is no automatic lock**: a phone left unlocked with Tawi open stays readable. `K_local` is stored wrapped by `K_wrapLocal`, so stolen storage files alone are useless.

## 4. Sharing a tree

1. **Learning a key.** Only from (a) a redeemed invite whose MAC verifies, (b) a QR scan in person, (c) a verified membership log, or (d) the server, if an owner's invite record vouches for the person and they read out the safety code (§7). Never from a server list alone. The **safety code** is 30 digits (about 99 bits); a 12-digit code was cheap to forge. The identity QR carries both keys in full and is the stronger check.
2. **Adding.** An owner appends a signed `member added` entry with the keys, role, details access and commitments to both tree keys, and uploads the sealed keys in the same request.
3. **Reading.** The member replays the log with an anchor (§6.1), checks each key against its commitment, opens the keyring and checks each older key too.

The commitment matters: a sealed box is anonymous, so without it a server could hand a member a key it knows.

## 5. Recovery

| Way back | Works when | Weakness |
|---|---|---|
| Recovery page (24 words and a QR) | every phone is lost | paper gets lost or found |
| Synced passkey | the person keeps the same Apple or Google account | tied to that account |
| Password | the person remembers it | guessable |
| A second phone (§3.4) | one phone survives | needs that phone |
| Trusted relatives, any 2 of 3 | everything above is gone | relatives can collude; the server sees who trusts whom. Switched off |
| Another owner re-invites | always, for shared trees | the person starts a new account |

Every tree is on the server, so any of the first three also brings every family back, with no backup file.

**Trusted relatives** are specified in `trusted-recovery.md`. The rules `social-recovery.ts` enforces, because the server is not trusted here either:

- The owner signs each share record and seals it to a trustee **confirmed in person or by safety code**. An identity taken from a tree is refused (F6).
- Sets are numbered. A trustee never replaces a newer set with an older one (F10).
- The trustee types the six words they hear from the requester. The app never prefills them and has no "they match" button. The delay runs on the trustee's own clock.
- The requester needs **two identity checks, from two helpers, that agree** (F3), over channels the server does not carry. The code cannot tell that two checks came from two people, so the screen asks the person to call a second helper.
- The threshold is the signed one and never below 2, whatever arrives. A bad share is reported and skipped.
- Keys are returned only if the bundle's public keys are the ones signed in the records.
- **If the person's trees do not appear afterwards, the app tells them to stop.** An account that is not theirs looks empty.
- Any device of the account can cancel alone; trustees need two.

**What remains:** two false checks that agree, plus the server, can forge a recovery. Enough trustees together can take over the account at any time, with or without the app, if they also hold the server's ciphertext. An old set stays usable with a copy of its old wrap until the identity keys are replaced, and the app cannot replace them yet.

## 6. Roles, signing and the membership log

The server enforces writes (§6.3) and clients enforce them again (§6.2) from signed data. Roles cover the whole tree: the CRDT cannot limit an editor to one branch.

### 6.1 The membership log

One append-only chain per tree. Each entry carries the tree id, its number, the hash of the one before and the signer's device certificate. Readers and the server run the same state machine (`log-state.ts`), the server over a whole request before it stores any of it (M3).

1. Entry 0 is `tree created`, signed by the creator. There is no other.
2. Numbers are consecutive, hashes match and every entry names this tree.
3. Every later entry is signed by a device of a **current owner**, certified under the identity the log records, and not revoked.
4. **Every removal, demotion (lower role or lost details access), device revocation and identity change needs a key rotation.** A log that ends before it is refused as incomplete.
5. Owners cannot remove or demote themselves, so a tree never loses its last owner. A device cannot revoke itself. Owners always have details access.
6. `member added` repeats the current commitments, and epochs rise by one.
7. **`identity changed` is refused** (brief 32). To give someone new keys, an owner removes them and invites them again.

**Rotation.** `key rotated` records, for every stream that wrote in the closing epoch, the last envelope accepted: its counter and hash (the cutoff). `planRotation` is the only way to build one. Before calling it, the owner syncs to the server's head, opens everything and resolves every hold.

**Anchors.** A server can write a perfectly formed log of its own, so a replay without an anchor fails with `fork`:

| Reader | Anchor |
|---|---|
| Creator | entry 0 holds their own account and identity, plus the vault's head after the first read |
| Anyone who has read before | the stored head must still be in the log |
| Newcomer | the log holds the head in the invite, the pinned inviter was an editor or owner there, and a later entry adds the newcomer's own keys |
| View-link reader (deferred) | the head sealed in the link. The key's commitment would not do, because a server can copy it |

**An identity learned from a log is only as trustworthy as that tree's owners** (F6):

- It counts for that tree only. Bringing someone into another family needs their QR, their safety code typed in, or an invite.
- A log that now records other keys for the reader fails with `mismatch`. An earlier wrong entry that was put right does not lock the reader out (M2): **the app warns, names who recorded it, and never shows that writing as the reader's own.**
- **Open: the app does not yet tell members when someone's keys change**, including by removal and re-adding, so that they can compare safety codes again. `view.identityChanges` lists the changes and nothing calls it. Nothing in the log proves that an owner scanned a code.

### 6.1.1 The account vault

One sealed record per account: each tree's newest verified log head, which person is "me", and which tree was open. It is bound to the account and a version number. It holds **no keys**.

- Phones write with compare-and-set and merge on conflict; heads only move forward.
- A phone refuses a version older than one it has seen. **A brand-new phone cannot tell an old record from a current one.** An older vault only weakens the anchor to an older head. It never lets the server forge a log.
- Two heads at one position with different hashes fail with `fork`.

### 6.2 What a client applies

All of it is in `openTreeEnvelope`, and every decision depends only on signed data, so clients with the same log and envelopes agree. In order:

1. The stream is this tree and the channel expects this kind.
2. An epoch newer than the log's is **held** until the log catches up.
3. A certificate of the signer verifies against the identity the log records for that account in that epoch. When several accounts certify one key, the author inside the ciphertext picks which, and that account's rights apply (M1).
4. The account's rights in that epoch allow the kind: owners and editors write documents, any member writes inbox items, details kinds need details access.
5. The device was not revoked before that epoch.
6. Nothing reuses a counter that an earlier rotation closed, and the envelope after a cutoff chains to it.
7. An envelope of a **closed epoch** counts only if it is on the chain that ends at the recorded cutoff. Until the reader has that chain it is held. So a removed member can neither backdate nor rewrite.
8. The signature, decryption and padding are right, and the author is the signer's account.
9. A log head the reader has not reached is held; one that differs is a fork, and the app warns. The error names the author, because any member can claim a head that never existed. A signed envelope of a known epoch that will not decrypt is treated as a possible fork.
10. Counters are consecutive per kind and device, and each envelope carries the hash of the one before. A gap is fetched again before anyone is told.
11. The Yjs client ids it lists belong to no other device (§6.4).

Rules the sync package and the app keep:

- Never authorise on `createdAt`.
- After every rotation, check `ReplayGuard.conflicts`. It reports work this phone accepted that the rotation did not record (H1). **Warn, keep what the phone holds**, and only then rebuild with a fresh guard.
- If a refused closed-epoch envelope comes from someone who is still a member, warn. Never skip it silently.
- Persist the guard even when `openTreeEnvelope` throws after advancing (L3).
- Every struct of an applied update must be under a client id the envelope listed. Deletions may refer to anyone's items and count as the signer's.
- `foldInbox` ignores an item whose claimed author is not its signer, counts reviews only from editors and owners, and lets only the proposer withdraw.
- Use a fresh Yjs client id for every session.

### 6.3 What the sync server checks

**Per push** (`checkEnvelopePush`): the signature; no rotation holds the pusher; the device is the session's device, not revoked, and certified under the identity the log records; the stream is this tree; the role and details access allow the kind; the epoch is **current**; the counter is the last plus one, and the previous hash matches.

**Per log change** (`checkLogAppend`): every rule of §6.1 over the whole request, with certificates checked against the identity **the log** records. The tree's Durable Object applies a rotation as `data-schema.md` §2.4.1 says: no push slips in between the check and the new epoch (F7), no stream is left out unnamed, and nothing is deleted.

The sync socket requires an exact `Origin`, because a WebSocket cannot send the custom header and `SameSite=Strict` still lets a sibling subdomain connect.

### 6.4 Snapshots, client ids and withholding

- **Only a signed update proves who wrote something.** A snapshot holds everyone's structs and is signed by whoever made it, so it can put words under another member's id. Label history that comes from one as unverified. Prefer owners' snapshots.
- **A snapshot never feeds the acceptance state** (F2), so nothing in one can make a reader refuse anyone's envelope.
- **The update that starts a client id owns it.** A reader who started from a snapshot cannot catch a current editor writing under an older id. We accept that.
- **A device claims the client ids in its own envelopes** when they come back, if nobody owns them. Without this a phone refused its own first upload.
- Nothing is pruned. If that changes, only an owner's snapshot may let updates go (`data-schema.md` §2.6), and M4 and L1 must be fixed first.
- **Withholding.** Every envelope carries the log head and state vector its author saw, and streams are numbered and chained. Clients can detect a hidden log entry, a missing envelope and a stale document. **A server that shows one member nothing new at all cannot be detected.**

### 6.5 Restricted fields of living people (brief 29)

A screen cannot hide a field from someone who holds the key, so each tree has a second document under the details key (`data-schema.md` §2.2).

- Every rotation replaces both keys. Withdrawing details access is a demotion, so it rotates. Granting it does not.
- **What a person already synced stays with them**, including anything written to the main document before it was marked private (brief 35).
- Anyone with the details key can copy what it protects.

## 7. Invite links

`https://<app>/j#<inviteId>.<s>`: browsers never send the part after `#`. From the 32-byte `s` come a payload key, a proof, a binding MAC key and a signing key (FORMATS.md §6). The server stores a hash of the proof, never `s`.

**Join mode:**

1. The sealed payload names the inviter with their keys and log head, the family's title hint and the role.
2. The invitee signs in or makes an account, and posts the proof, their account and a MAC over their public keys. **The server ends the invite after 10 wrong proofs.**
3. The inviter's phone checks the MAC with its own copy of `s`, so a server cannot swap the newcomer's keys. The inviter sees the name and safety code and approves. The role and tree come from the inviter's own record, not the server's row.
4. **Another owner can approve instead.** Their phone has no `s`, so two things replace it:
   - **An invite record**, posted by the inviter to the `details-inbox`, with the invite's id, role, name, expiry and a public key derived from the link.
   - **The newcomer's signature** with that key over the invite id, their account and both their keys.

   The app offers "Let them in" only if the record was signed by someone who is an owner **now**, on a device that is not revoked, under the identity the log gives them now; names this invite and the server's role; has not expired; has no `invite-closed` from an owner; and carries the key that verifies the signature. It checks again on tap. Anyone else waiting appears with no name, role or button.

   This owner still **types** the safety code the newcomer reads out, because someone else may have used the link. The app never shows the code it expects, because people confirm a code on screen without listening.

A forwarded or intercepted link gives only a request that an owner must approve. Defaults: single use, 7 days. A spoken code does not protect against a server that also has the link: guessing 6 digits offline takes about a day.

**Handling the link.** Read the fragment, call `history.replaceState` at once, keep it sealed through sign-up, and never put it in a redirect, log or error report. The inviter's name and the title hint are untrusted text.

**Who can invite.** Only owners today. Editor invites are deferred: the editor would vouch with a signed inbox item (never the link secret), an owner would type the newcomer's code, and the newcomer would get no more than the editor holds. Removing or demoting someone ends their pending invites (F12). A newcomer always trusts the inviter to name the right tree.

**View mode (deferred).** The payload would carry the tree key, so anyone with the link could read until it expires. The holder keeps the key afterwards, so revoking one rotates the epoch.

## 7.1 Form links ("Ask for their side")

A keeper asks a relative with no account about one person. Link: `https://<app>/f#1.<token>.<link public key>.<first name>`.

| Value | Who holds it | What it allows |
|---|---|---|
| `token` | anyone with the link; the server stores its hash and sees it when an answer is posted | leaving an answer |
| Link public key | anyone with the link, never the server | sealing an answer |
| First name | anyone with the link, never the server | naming the person on the page |
| Link secret key | the keeper's phones | opening answers |

1. The keeper's phone uploads the token's hash and a **link record** sealed under `K_vault`, bound to the account and link, so another phone of the account can collect.
2. The relative's browser pads the answer, seals it to the link key and posts it with the token.
3. The keeper's phone opens and validates it, posts it as a suggestion to the `details-inbox`, and deletes the server's copy once the suggestion is stored (or, with photos, decided on). The suggestion id is a keyed hash, so collecting twice lists it once and the server cannot compute it.

**Photos.** Up to 3 per answer, each sealed to the link key and named in the answer by id and hash, so the server cannot swap one. The keeper's phone checks from the header that a file is a 640-pixel square JPEG or WebP before decoding it, then redraws it: no byte of the file enters the family. Only the account that made the link can open the photos, so they are lost if another keeper decides the answer.

**The link is a bearer secret.** Whoever has it can leave answers under any name until it expires (14 days) or is cancelled. They cannot read answers or the tree. An answer is only a claim: it may only add people, marriages and parent links, and only after an owner or editor accepts.

## 8. Same-person proposals between trees (brief 9)

The server must not learn that proposals in two trees concern the same person.

1. The proposal stays in the proposer's own sealed storage.
2. Each tree gets its own inbox item: the local person, a reference to the other side sealed under the other tree's key and bound to this tree, and the summary the proposer approved. Each has a fresh random id and common padding.
3. **Open: the two must be posted at independent random times within 24 hours, and the app does not do that.** `proposeLink` (`apps/app/src/cross/actions.ts`) writes to both trees within seconds, so the server can guess from the timing that two trees share a person. `postAfter` in `@tawi/domain` is ready for the delay. Even with it, timing over many proposals from one member could hint at a link.
4. An approving editor writes the link, copying the sealed reference unchanged. Members who cannot read the other tree see only the summary.

## 9. Revocation and key rotation

An owner syncs, calls `planRotation`, and the Durable Object applies the log entries, new keys and keyrings in one step, closes the removed member's sockets and refuses the old epoch. If two owners rotate at once, the second retries. There is no way for a member to leave by themselves: an owner must remove them.

**A removed person keeps** what they synced and the old keys. **They lose** all future edits and photos, all server access, and the ability to write anything others will accept.

**Deep rotation** (re-encrypting every blob) is not built. It matters only if the removed person also gets the server's ciphertext.

### 9.1 Rotating the master key

- **A new master key alone revokes nobody** (F5). Whoever holds an old secret and a copy of the old wrap already has the identity keys. So identity keys are replaced whenever access must be revoked (brief 31): a lost phone, a leaked password, a removed trustee, a replaced recovery page, and after any recovery. `rotateMasterKey` takes the reason; only `hygiene` keeps the identity.
- Replacing an identity keeps the old certificates and old box key until each tree's log shows the new one (F4).
- The server requires a fresh proof and a signature by the current identity over the whole request (M5), checks the bundle version, deletes the old wraps and ends every other session.
- Other members learn a new identity only from the membership log. An owner **removes the person and invites them again**, tree by tree. A sole owner cannot be removed, which is why every shared tree needs two.

**Open: the app never calls this.** The crypto and the endpoint exist, but "Remove this phone" only revokes the device. The removed phone keeps the keys it had.

## 10. Groups

Not built. The plan: a group secret per epoch, sealed to each member, gives a group box key that a tree key can be sealed to. That box key must come from the group's own signed log (a reserved stream kind), **never from the server**. Removing someone from a group marks every tree shared with it for rotation. For groups of thousands, look at MLS (RFC 9420).

## 11. Several devices

- **A backup is never merged into a shared family as raw state.** Structs under other devices' ids could not be sent, and the phone would drift. If the backup is of the same family, the records the tree lacks are added as one ordinary, undoable edit, refused for a viewer. Records the tree already has stay, so a restore never undoes someone else's removal. A backup of another family is refused. Photos the server lacks are uploaded again.
- **`device revoked` alone does not stop a thief:** a device that held the identity keys can certify a new device id. The app must never offer revocation alone as protection for a lost phone. It is a signed log entry, so a server cannot hide it from clients that see the log grow.

## 12. The web app itself

The largest practical risk is a server that sends changed JavaScript to steal keys. A browser app cannot fully solve this. What is built and what is not is in `../delivery/deployment.md`.

## 13. What we skipped from known designs

- **Signal's and Matrix's per-message ratchets:** a family tree is a long-lived document that new members must read in full, so ratchets add cost without benefit.
- **PGP and SRP (Proton):** Argon2id with `authKey`, and OPAQUE later.
- **Link-only access as the default (Excalidraw):** forwarding a link must not grant access.
- **MLS:** our groups are small. It is the upgrade path if they grow.

## 14. What the server can see

**For every tree:** that it exists, its id, creation and last-write times, padded size, number of envelopes, which accounts are members with which role, their public keys, the signed membership log (no names) and the sealed keys. A private family differs from a shared one only in having one member.

**For every account:** public keys, the sealed key bundle, the login handle and email (kept apart from the account row), devices, the vault's size and version, when it last signed in, and who its trusted relatives are if it has any.

**For each form link:** the tree, the account that made it, when it was made and expires, the token's hash, the size of the sealed record, and the number, times and padded sizes of answers and photos.

**IP addresses** at connection time, neither stored nor logged by us.

**Never:** names, dates, places, relationships, notes, photos, the vault's contents, whom a form link is about, or anything in an answer.

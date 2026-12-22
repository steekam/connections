# Data schema: rules the code cannot show

The types and tables live in code. This file keeps the reasons, the server's rules and what the server can see. Section numbers are fixed, because code comments cite them.

| What | Where |
|---|---|
| Record types and ids | `packages/domain/src/{records,ids,dates,names,suggestions,sameAs}.ts` |
| Yjs layout, the split into two documents | `packages/sync/src/{layout,split,mapping,stores}.ts` |
| Messages between phone and server | `packages/sync/src/protocol.ts` |
| Envelope bytes | `packages/crypto/FORMATS.md` §3 |
| D1 tables | `apps/api/migrations/` |
| Durable Object tables and rules | `apps/api/src/tree-sync.ts`, `packages/crypto/src/{server-rules,log-wire}.ts` |
| Stores on the phone | `apps/app/src/data/db.ts` |

**The server never merges or reads a tree.** It orders envelopes, checks the sender's signature and role, stores them and passes them on. Merging, validating and compacting happen on phones.

## 1. Records on the phone

- Ids are random 128-bit values in Crockford base32, made on the phone.
- A fuzzy date keeps the user's own words in `text`. The interval used for sorting is computed, never stored.
- Unknown keys from a newer app pass through. Schema changes add optional fields and run lazily on read. A breaking change needs a new snapshot at a new `schemaVersion`; an older app that meets a higher version goes read-only and asks to update.

## 2. Storage and sync of a tree

### 2.1 Why Yjs

It is small (about 25 KB), widely used, has undo built in, and its updates merge in any order, so they can travel as opaque ciphertext. Automerge's signed history fits our model better, but its WASM size and load time hurt mid-range phones, and our signed envelopes already say who wrote each batch. A custom log would cost months on undo and text.

### 2.2 Document layout

- **Each person is a nested map**, so two relatives who edit different fields of one person both win. Each name or event is one whole value, so the last writer wins there.
- **Deleting writes a `removed` tombstone**, never a map delete, so links made elsewhere meanwhile do not dangle.
- **Not built:** an owner-only purge, needed when a living person asks to be removed.
- **The details document (brief 29)** is a second Yjs document under the details key. Only members with details access can read or write it. A reader with the key lays it over the main one.

| Restricted (details document) | Stays in the main document |
|---|---|
| For living people: every event, citations, gender, extensions, name validity dates, notes, facts other than `clan`, `ageSet` and `totem`, `document` and `audio` media, and places only restricted records use | Names, sex, life status, relationships (parent links; union kind and status) |
| Union start, end and place when either partner is living | |
| Hidden people, whole records, with every parent link, union and note that touches them | Nothing: no id or reference to a hidden person |

Rules:
- Unknown life status counts as living unless the person was born more than 100 years ago (brief 21).
- A removed or placeholder person follows the same rule as before removal.
- A field lives in one document: writing it to one removes it from the other. When a person is recorded as dead, an editor with details access moves their records to the main document. When someone turns out to be living, or is hidden, the records leave the main document; readers who already synced keep what they had.
- Editors without details access cannot edit restricted fields; the app says so.
- A photo used by a restricted record has its key sealed under the details key.
- In the details document the persons map is flat (`<PersonId><field>`), because two devices that each create a nested map for the same person would lose one's fields.
- Letting an owner show a living person's birth year in the main document is not built.

### 2.3 Envelopes

One envelope carries one batch of merged Yjs updates, one snapshot, one inbox item or one vault record. The kinds are `update`, `snapshot`, `inbox`, `vault`, and `details-*` versions of the first three.

- Receivers use `openTreeEnvelope`, which applies crypto-design §6.2; they never reimplement it.
- `counter` is consecutive per kind, stream and device, and `prevHash` chains each envelope to the one before. The phone stores a stream's position in the same IndexedDB transaction as the outbox entry, and one tab sends, in order (Web Locks).
- Size buckets: 512 B, 2 KB, 8 KB, 32 KB, 128 KB, then multiples of 128 KB.
- Snapshots are deflated before sealing. Updates are not: they are small and padding dominates.
- A proposer without details access can post only to the plain inbox, which every member reads; the app says so.

### 2.4 Sync protocol (one Durable Object per tree)

1. The phone opens a WebSocket at `/sync/:treeId`. The Worker requires an exact `Origin`, checks the session and membership in D1, then hands over to the object `tree:<treeId>`. A member without details access is never sent details envelopes.
2. `hello { lastSeq, logSeq }` → a `log` message (entries after `logSeq`, and every device certificate) → every envelope after `lastSeq`, **the device's own included** → `caught-up` → live envelopes. A `log` message always precedes the first envelope that depends on it. A phone that finds a gap sends `hello` with `lastSeq: 0`.
3. `push { envelope }` → the object verifies the signature, then `checkEnvelopePush`: no hold, session device, tree, revocation, a certificate under the identity the log records (`uncertified` otherwise, because every reader would refuse the envelope and the stream would jam), role and details access, the **current** epoch, and counter and `prevHash` following the stream's head. It never trusts `createdAt`.
4. Offline edits wait in an outbox. If the epoch changed meanwhile, the push is rejected with the heads of the device's streams; the phone fetches the new keys and **seals its whole outbox again, in order**, because changing one envelope changes every later `prevHash`.
5. `seq` is one counter per tree across all kinds.
6. The account vault does not travel this way: it is one sealed record in D1, written with compare-and-set on its version (crypto-design §6.1.1).

#### 2.4.1 Rotation (review 2, F7; review 3, H1 and L4)

The object checks and stores a rotation with no `await` in between, so no push can slip in.

1. The owner syncs to the head and builds the request with `planRotation`, adding `seenSeq` (the last `seq` it processed) and `dropped` (streams it saw and chose to leave behind; normally empty).
2. The server runs `checkLogAppend` over **all** entries, verifies every signature and checks that the signer is the session's account.
3. **Hold first (L4).** For 2 minutes it refuses pushes from the accounts and devices being removed, so that they cannot keep moving `seenSeq`. After a refusal the hold stays, so the owner's retry succeeds.
4. `checkRotation`: `seenSeq` is the last `seq`; each cutoff is a stored envelope of the closing epoch with that hash; every stream with an envelope in the closing epoch has a cutoff at its newest envelope or is named in `dropped`. For the last rule the refusal is `OmittedStreams`, which the owner sees as "work from Njeri's phone would be lost".
5. In one transaction it stores the entries, keys, keyrings and the new epoch, sets each stream back to its cutoff and marks later envelopes `cut_off`. **It deletes no envelope** (H1). Clients still receive cut-off envelopes, refuse them, and warn if the author is still a member.
6. It closes the sockets of removed members, tells the others, and mirrors the membership to D1 for the Worker's access checks.

A busy tree can make `seenSeq` stale; the owner retries. The server's rules cannot stop a malicious server from leaving a stream out. Phones that held it notice (`ReplayGuard.conflicts`).

### 2.5 Inbox

Suggestions, reviews and withdrawals are sealed under the inbox subkey. Phones work out a suggestion's status from the items in order; the server sees only who posted an item and its size bucket.

- **Suggestions from form links** (`source: 'form'`, crypto-design §7.1) and their reviews always go to `details-inbox`. Viewers get no details key, so they never see them. `proposedBy` is the account that made the link; `evidence.name` is what the relative typed, which nothing checks. Readers ignore a form suggestion proposed by a viewer, or one that does more than add people, unions or parent links. A keeper without details access cannot post an answer; it waits on the server for its 30 days.
- **Invite records** (`invite`, `invite-closed`; crypto-design §7) go there too, so viewers do not learn who was invited. Readers take the account whose device signed the envelope, and ignore the item unless that account is an owner now.
- Apps ignore an item they cannot decode.

### 2.6 Snapshots and retention

**Nothing is pruned (brief 32).** The server keeps every envelope. Snapshots are only a cache: a new phone may show one first, then applies every update from the start, and nothing in a snapshot reaches the acceptance rules (review 2, F2).

**Before pruning is switched on**, fix review 3's M4 and L1: keep the newest **owner's** snapshot of each kind until a later owner's snapshot replaces it, and start new phones from that one. Then: delete an update only once it is 30 days old and covered by an owner's snapshot of the same document; never prune inbox items; always keep the newest envelope of every stream; refuse a snapshot whose state vector is behind the phone's own.

### 2.7 Sizes (measured on a Mac, not on a low-end phone)

A synthetic tree of 5,000 people is 2.9 MB of Yjs state in the main document and 0.4 MB in the details one, about 1 MB gzipped. Applying it takes 59 ms, decoding and validating 177 ms. A one-field edit becomes a 720-byte envelope. Publishing the whole tree takes 34 envelopes, about 5 MB with padding.

### 2.8 On the phone (IndexedDB)

Every tree is on the server from the start as a one-member tree, so this is a working copy. Only ids and routing fields are in the clear; every other value is sealed with `K_local`. Edits made before the first upload are carried into the engine's documents and sent as ordinary updates. An unlocked app keeps `K_local` in memory; there is no auto-lock.

### 2.9 Photos (R2)

Phones encrypt each file, pad it, and upload it to `blob/<treeId>/<blobId>`. The file's key, sealed under the tree key, and the hash of the encrypted file live only in the tree. A reader checks the hash first, so neither a viewer working with the server nor a removed member can swap a photo. Thumbnails are separate files, so the tree never downloads originals.

- **Limits:** 150 KiB per file, 100 MB per family, 500 uploads per account in 24 hours. An upload reserves its row (`pending_since`) before it stores the file; an unfinished one is dropped after 15 minutes.
- **Deleting.** The server cannot read the tree, so an editor's phone lists the family's files and marks which are unused and which are back in use. The Worker's 30-minute cron deletes a file 30 days after it was marked unused. Until then it still counts toward the 100 MB.
- **The rules lean towards keeping a photo.** A phone marks files unused only when it is fully synced, has details access, can read every record, and has no warning or refused change. The server ignores an unused mark on a file less than a day old, and keeps a file marked both ways. If a photo in the tree has lost its file, an editor's phone that still has a copy uploads it again.

## 3. What the server stores (D1)

### 3.1 Tables

`apps/api/migrations/` defines them. What the SQL does not say:

- No table holds a name, date, place, tree title or group name.
- The membership log, wrapped tree keys and keyrings live in the Durable Object. The D1 tables `membership_log`, `tree_key_wraps` and `tree_keyrings` are unused, and so are the group tables. `tree_members` is a copy the object writes for the Worker's access checks.
- Revoked devices, old certificates and old identities are kept, because old envelopes still need them.
- `auth_verifier` is an HMAC of the `authKey` a phone sends, keyed with `AUTH_PEPPER`. `login_hash` is an HMAC of the email or phone number. `recovery_kits.auth_verifier` is a plain SHA-256.

**Form links** (`apps/api/src/handlers/forms.ts`). The server never writes to the tree.
- Only an owner or editor can make a link. Only the account that made it can collect, delete or cancel, while still an owner or editor.
- Answering needs no account. It is limited to 10 tries a minute per address and per token. Unknown, cancelled and expired links give the same `NotFound`.
- A link lasts 14 days and holds at most 5 waiting answers; collecting one frees its place.
- A photo is at most 150 KiB; a link holds 15, and all of one account's links 60. An answer must claim a photo within an hour.
- An answer is deleted once its suggestion is in the family inbox (with photos, once it is decided on), and otherwise **30 days after it was sent**. Cancelling a link, removing its maker from the tree or making them a viewer deletes the link and its answers at once. Photos go with their answer, or after two hours if none claims them.

### 3.3 What the server can see

| Field | Why the server needs it | What it reveals |
|---|---|---|
| Login hash | Find the account at password login | Whether a guessed email or phone has an account, to someone who also has the pepper |
| `account_emails.email` | Security notices (brief 28) | **The address, in clear.** Kept when the login is an email |
| Public keys, sealed bundles, wrapped keys | Store them for the phone; check signatures | Ciphertext only, padded |
| Salt, limits, `auth_verifier` | Password login | Allows offline guessing by someone with the server's data (threat-model §4.1) |
| Passkey id, public key, counter | Passkey login | The authenticator, not the person |
| Trustees, threshold, delay; requests and cancellations | Route shares, run the wait | **Who trusts whom**, and that a recovery is under way |
| Devices, certificates, identities, sessions | Access, signature checks | Number of phones, last-seen day, login times, how often keys changed |
| Trees, `tree_members`, the membership log | Access control | **The membership graph** and its history, tree age, how often members leave |
| Invites and redemptions | Single use, expiry, approval | That someone was invited to a tree, and who joined |
| Photo rows | Limits, access, deletion | Rough count and size of photos per tree |
| Form links, answers, photos | Hold answers | That a keeper asked something, how many answers came, when, and their padded size |
| Vault version and size | Refuse a stale write | How often it changes |
| Envelope header, padded size, time received | Ordering, signature and role checks | **When and how much** each device writes |
| IP address, user agent | Running the service | Rough location; used for rate limits, never stored by us |

**Not visible:** names, dates, places, relationships, notes, photos, tree titles, display names, which people are linked across trees (except by timing, crypto-design §8), search queries, match and relationship results, and everything a relative types into a form link.

## 4. Rules the Worker enforces for accounts and logs

The cryptography does not need these rules to keep keys secret, but the owner's chance to refuse does.

- **Sessions** travel in HttpOnly, Secure, SameSite=Strict cookies, never in a body. Requests that change state need the `x-tawi-request` header. A registered phone gets a new session by signing a single-use challenge with its device key.
- **Changing the master key** (review 3, M5) needs more than a session: a fresh proof (passkey assertion with user verification on a challenge under 5 minutes old, the password's `authKey`, or the recovery page's), **and** a signature by the account's current identity key over the whole request. It is one batch with compare-and-set on `key_bundle_ver`; replaced keys stay in `account_identities`, unlisted wraps are deleted, and other sessions end. The app may show a new safety code only after the call succeeds (M2).
- **Devices** (M1): `checkDeviceRegistration` requires that the certificate names the signed-in account and that neither the device id nor its key belongs to another account. A certificate is never deleted while its device exists.
- **Log appends** (M3): `checkLogAppend` runs the same state machine as every reader over the stored entries and all entries of the request. The server verifies every signature it returns, then stores all entries or none. The signer must be the session's account. A `key rotated` entry is accepted only through a rotation. Certificates are checked against the identity the **log** records for the signer, not the account's current one.
- **Invites:** only owners create them, to join only. Removing or demoting a member revokes their pending invites. Any owner may decide on a newcomer.
- **Adding a phone by QR:** the new phone registers the request id and `SHA-256(deviceLinkProof)` before it shows the code. It accepts one answer, from a full session of the account, and is deleted after 2 minutes. **Collecting needs the proof**, so someone who photographed the code gets nothing.
- **Trusted-relative recovery** (`trusted-recovery.md`): the shares are released only with enough distinct accepted trustees, after the wait, on an uncancelled request, to the holder of the proof. Unknown accounts get a plausible answer. The server refuses a set whose `generation` is not higher than the last, and a new set replaces the old wrap and shares in one batch.

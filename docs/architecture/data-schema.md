# Data schema

Status: proposal from the architecture worker. Implements the model in `domain-model.md`; key names refer to `crypto-design.md`.

## Summary of decisions in this file

1. **Yjs** is the CRDT. Each tree is one `Y.Doc`. Clients batch local changes for about two seconds, encrypt and sign the batch as one **envelope**, and send it to the tree's Durable Object.
2. The server never merges or reads documents. It orders envelopes (assigns `seq`), checks the sender's role and signature, stores them, and fans them out.
3. **Compaction is a client job.** An editor's device periodically writes an encrypted, signed snapshot. The server prunes updates the snapshot covers after a 30-day grace period.
4. Each tree also has an **inbox** stream for Suggestions (domain-model §4). Viewers may write to the inbox but not to the document.
5. The server's D1 database holds no names, dates, places, tree titles or group names. Login identifiers are stored only as a keyed hash. The one exception is an optional email address kept for security notices (brief 28).
6. All ciphertexts are padded to size buckets so the server learns sizes only roughly.

---

## 1. Client-side plaintext schema (TypeScript)

These types describe decrypted data on the device. IDs are random 128-bit values in Crockford base32 (26 chars), created on the client.

```ts
type Id<T extends string> = string & { readonly __kind: T };
type PersonId = Id<'person'>; type UnionId = Id<'union'>; type ParentLinkId = Id<'parentLink'>;
type PlaceId = Id<'place'>; type SourceId = Id<'source'>; type NoteId = Id<'note'>;
type MediaId = Id<'media'>; type NameId = Id<'name'>; type EventId = Id<'event'>;
type TreeId = Id<'tree'>; type AccountId = Id<'account'>; type DeviceId = Id<'device'>;
type SuggestionId = Id<'suggestion'>; type SameAsLinkId = Id<'sameAs'>;
type IsoInstant = string; // "2026-11-28T18:00:00Z"

// ---------- Dates ----------
interface PartialDate { y: number; m?: number; d?: number }
type Calendar = 'gregorian' | 'julian' | 'ethiopian' | 'hijri' | 'hebrew';
interface FuzzyDate {
  kind: 'exact' | 'about' | 'before' | 'after' | 'between' | 'estimated' | 'unknown';
  start?: PartialDate;           // the date, or lower bound for 'between'
  end?: PartialDate;             // upper bound for 'between'
  calendar: Calendar;
  text?: string;                 // the words the user used
}
// Derived, never stored: interval in days since 0001-01-01 (proleptic Gregorian)
interface DateInterval { earliest: number; latest: number; openStart: boolean; openEnd: boolean }

// ---------- Names ----------
type NamePartType = 'given' | 'family' | 'clan' | 'patronymic' | 'matronymic' | 'baptismal'
  | 'nickname' | 'maiden' | 'honorific' | 'particle' | 'generation' | 'other';
interface NamePart { type: NamePartType; value: string }
interface PersonName {
  parts: NamePart[];
  kind: 'birth' | 'married' | 'baptismal' | 'religious' | 'nickname' | 'alias' | 'clan' | 'initiation' | 'other';
  script?: string; lang?: string;
  displayOrder?: 'given-first' | 'family-first' | 'as-written';
  validFrom?: FuzzyDate; validTo?: FuzzyDate;
}

// ---------- Core records ----------
type Sex = 'female' | 'male' | 'intersex' | 'unknown';
type LifeStatus = 'living' | 'deceased' | 'unknown';
interface Citation { sourceId: SourceId; detail?: string; quality: 'primary' | 'secondary' | 'hearsay' }
interface LifeEvent {
  type: 'birth' | 'death' | 'burial' | 'baptism' | 'initiation' | 'migration' | 'residence'
      | 'education' | 'occupation' | 'military' | 'other';
  date?: FuzzyDate; placeId?: PlaceId; description?: string; citations?: Citation[];
}
interface MediaRef { mediaId: MediaId; role: 'portrait' | 'document' | 'photo' | 'audio';
                     regions?: { box: [number, number, number, number] }[] }  // normalised x,y,w,h
interface Tombstone { by: AccountId; at: IsoInstant; undone?: true }  // undone: an add that was undone

interface Person {
  id: PersonId;
  names: Record<NameId, PersonName>;
  primaryNameId?: NameId;              // required unless isPlaceholder
  sex: Sex; gender?: string;
  lifeStatus: LifeStatus;
  events: Record<EventId, LifeEvent>;
  facts: Record<string, string>;       // 'clan', 'ageSet', 'religion', 'occupation', …
  mediaRefs: Record<MediaId, MediaRef>;
  citations: Citation[];
  isPlaceholder: boolean;
  createdBy: AccountId; createdAt: IsoInstant;
  removed?: Tombstone;
}

type UnionKind = 'marriage-civil' | 'marriage-religious' | 'marriage-customary'
  | 'cohabitation' | 'engagement' | 'unknown';
type UnionStatus = 'ongoing' | 'separated' | 'divorced' | 'widowed' | 'annulled' | 'unknown';
interface Union {
  id: UnionId; partnerA: PersonId; partnerB: PersonId;
  kind: UnionKind; status: UnionStatus;
  start?: FuzzyDate; end?: FuzzyDate; placeId?: PlaceId;
  rankForA?: number; rankForB?: number;  // 1 = first spouse of that partner
  citations: Citation[]; removed?: Tombstone;
}

type ParentLinkType = 'biological' | 'adopted' | 'step' | 'foster' | 'guardian' | 'unknown';
interface ParentLink {
  id: ParentLinkId; childId: PersonId; parentId: PersonId; type: ParentLinkType;
  unionId?: UnionId; start?: FuzzyDate; end?: FuzzyDate;
  confidence: 'confirmed' | 'probable' | 'possible';
  citations: Citation[]; removed?: Tombstone;
}

interface Place { id: PlaceId; name: string; kind?: string; parentPlaceId?: PlaceId;
                  altNames: { name: string; lang?: string; from?: FuzzyDate; to?: FuzzyDate }[];
                  geo?: { lat: number; lon: number; precisionKm: number } }
interface Source { id: SourceId; title: string; kind: 'oral' | 'document' | 'certificate' | 'register' | 'book' | 'web';
                   author?: string; date?: FuzzyDate; mediaIds: MediaId[] }
interface Note { id: NoteId; about: { kind: 'person' | 'union' | 'tree'; id: string };
                 author: AccountId; createdAt: IsoInstant /* body is a Y.Text, see §2.2 */ }

interface MediaAsset {
  id: MediaId; blobId: string; blobKey: Uint8Array;       // blob key sealed under the tree key
  blobHash: Uint8Array;                                   // hash of the encrypted blob (FORMATS.md §4)
  mime: string; byteLength: number; width?: number; height?: number; durationMs?: number;
  thumbnail?: { blobId: string; blobKey: Uint8Array; blobHash: Uint8Array; width: number; height: number };
  takenAt?: FuzzyDate; caption?: string;
  people: Record<PersonId, { box?: [number, number, number, number] }>;
}

// ---------- Cross-tree ----------
interface PersonRef { treeId: TreeId; personId: PersonId }
interface PersonSummary { name: string; birth?: FuzzyDate; death?: FuzzyDate; parents: string[] }
interface SameAsLink {
  id: SameAsLinkId; localPersonId: PersonId;
  remote: Uint8Array;                  // sealed PersonRef, see crypto-design §8
  remoteSummary: PersonSummary;
  proposedBy: AccountId; approvedBy: AccountId; approvedAt: IsoInstant; removed?: Tombstone;
}

// ---------- Tree document root ----------
interface TreeSettings {
  nameOrder: 'given-first' | 'family-first'; defaultCalendar: Calendar;
  aboutWindowYears: number;            // default 5
  presumeDeceasedAfterYears: number;   // default 100
}
interface TreeMeta { schemaVersion: number; title: string; rootPersonId?: PersonId; settings: TreeSettings }
interface MemberProfile { displayName: string; photoMediaId?: MediaId }  // shared into the tree by each member

// ---------- Inbox (separate stream) ----------
type Change =
  | { op: 'addPerson'; draft: Omit<Person, 'createdBy' | 'createdAt'> }
  | { op: 'editPerson'; id: PersonId; patch: Partial<Person> }
  | { op: 'addUnion'; draft: Union } | { op: 'editUnion'; id: UnionId; patch: Partial<Union> }
  | { op: 'addParentLink'; draft: ParentLink } | { op: 'editParentLink'; id: ParentLinkId; patch: Partial<ParentLink> }
  | { op: 'removeRecord'; kind: 'person' | 'union' | 'parentLink'; id: string }
  | { op: 'addSameAsLink'; draft: Omit<SameAsLink, 'approvedBy' | 'approvedAt'> };
type InboxItem =
  | { type: 'suggestion'; id: SuggestionId; source: 'relative' | 'same-as' | 'import' | 'match' | 'form' | 'voice';
      proposedBy: AccountId; createdAt: IsoInstant; changes: Change[];
      evidence?: { name?: string; text?: string; mediaIds?: MediaId[] }; supersedes?: SuggestionId }
  | { type: 'review'; suggestionId: SuggestionId; by: AccountId; at: IsoInstant;
      outcome: 'applied' | 'partly-applied' | 'rejected'; appliedChangeIndexes: number[]; comment?: string }
  | { type: 'withdraw'; suggestionId: SuggestionId; by: AccountId; at: IsoInstant }
  | { type: 'invite'; inviteId: string; role: 'owner' | 'editor' | 'viewer'; name: string;
      expiresAt: number; publicKey: Uint8Array }            // crypto-design §7
  | { type: 'invite-closed'; inviteId: string };

// ---------- Personal vault (per user) ----------
interface SameAsProposal {
  id: string; refA: PersonRef; refB: PersonRef; createdAt: IsoInstant;
  basis: { score: number; features: { name: string; weight: number }[]; note?: string };
  disclosure: { toA: PersonSummary; toB: PersonSummary };
  sides: Record<'A' | 'B', { suggestionId?: SuggestionId; postAfter?: IsoInstant;
                              status: 'private' | 'pending' | 'approved' | 'rejected' }>;
}
interface PersonalVault {
  proposals: Record<string, SameAsProposal>;
  notSame: Record<string, { a: PersonRef; b: PersonRef; at: IsoInstant }>;  // key = sorted pair
  savedQueries: { a: PersonRef; b: PersonRef; label?: string }[];
}
```

## 2. Storage and sync of a tree

### 2.1 CRDT choice

| Criterion | Yjs 13 | Automerge 3 | Custom LWW op log |
|---|---|---|---|
| Bundle (min+gz) | ~25 KB JS | ~0.3–0.6 MB WASM (sources disagree) | ~5 KB |
| Memory, 5,000-person tree | 1.4 MB state, 164 KB gzipped (measured, see §2.7) | Much improved in 3.0 (>10× less than 2.x per Automerge); not measured here | Smallest |
| Maturity in production | Very high (many editors, y-indexeddb, y-websocket) | High, smaller ecosystem | Ours to maintain |
| Undo | `Y.UndoManager`, scoped per origin | Manual (patch inversion) | Must build |
| History and attribution | No built-in change hashes; we attribute via envelope signatures | Hash-linked change DAG per actor; natural for signing | Each op signed directly |
| Text in notes | `Y.Text` / ProseMirror binding | Rich text supported | Must build |
| Works as opaque encrypted transport | Yes (binary updates, commutative, idempotent) | Yes (change chunks) | Yes |
| Snapshot/compaction | `encodeStateAsUpdate`, GC of deleted content | `save()` compacts | Must build |

**Recommendation: Yjs.** It is the smallest and most battle-tested option, has undo and IndexedDB persistence ready, and runs well on low-end phones. Automerge's hash-linked history would make attribution neater, but our signed envelopes give per-batch attribution, and Automerge's WASM size and load time hurt the mid-range-Android target. A custom op log would make per-op signing and validation easy but would cost months on undo, text and edge cases. Loro is promising but younger; revisit in 2027.

What the server cannot do under any choice: merge, validate content, or compact. All three run on clients (BRIEF 1).

### 2.2 Document layout (Yjs)

Built in `packages/sync` (`layout.ts` holds every key). Keys are one or two letters, the fixed word lists (sex, event type, union kind…) are stored as numbers, defaults are left out, and record ids are not repeated inside records. Unknown keys from a newer app pass through under their own names.

```
Y.Doc "main" (one per tree, encrypted under the tree key)
├─ m  meta:        Y.Map  { v schemaVersion, t title, r rootPersonId, s settings }
├─ p  persons:     Y.Map<PersonId, Y.Map>, one key per field, with no maps inside:
│        s sex, l lifeStatus, g gender, p primaryNameId, h isPlaceholder, H hidden,
│        cb createdBy, ca createdAt, x removed, X extensions,
│        n.<NameId>, e.<EventId>, f.<fact>, m.<MediaId>   (one plain value each)
│        q.<unique>: [order, citation]
├─ u unions, l parentLinks, g places, s sources, a media, x sameAsLinks, f profiles:
│        Y.Map<id, plain object>
└─ n  notes:       Y.Map<NoteId, Y.Map { a about, u author, c createdAt, b body: Y.XmlFragment }>
```
Persons are nested `Y.Map`s so that two relatives editing different fields of the same person both win. Each name or event is a whole plain value, so concurrent edits to the same name resolve last-writer-wins, which is the behaviour users expect. Deletion is a `removed` tombstone, never a map delete, so links do not dangle after a concurrent edit.

**The details document (brief 29).** A second `Y.Doc`, encrypted under the details key and synced with the `details-*` envelope kinds. Only members with details access can read or write it. It has the same top-level names and holds only what is restricted; a reader with the key overlays it on the main document.

| Restricted (details document) | Stays in the main document |
|---|---|
| For living people: events (exact dates and places), facts that are private or give contact or location, notes, citations, and the media and places that only restricted records use | Names, sex, life status, relationships (parent links; union kind and status), a birth year only if the owner allows it |
| Union start, end and place when either partner is living | |
| Hidden people, whole records, with every parent link, union and note that touches them | Nothing: no id or reference to a hidden person |

- Unknown life status counts as living unless born more than 100 years ago (brief 21).
- A person with `removed` or placeholder status follows the same rule as before removal.
- When a person is recorded as dead, an editor with details access moves their records to the main document. The reverse (a person turns out to be living, or becomes hidden) removes them from the main document and writes a new main snapshot; readers who already synced keep what they had.
- Editors without details access cannot edit restricted fields; the app says so.
- A blob used by a restricted record has its key sealed under the details key (`sealBlobKey`).

Built in `packages/sync/src/split.ts`. In the details document the persons map is flat (`p`: `<PersonId><field>`), because a person gets restricted fields long after they are created and two devices creating a nested map at once would lose one's fields. Restricted for a living person: every event, citations, gender, extensions, name validity dates (`d.<NameId>`), facts other than `clan`, `ageSet` and `totem`, and `document` and `audio` media. A field lives in one document: writing it to one removes it from the other. A birth year in the main document "if the owner allows it" is not built.

Schema migrations: `meta.schemaVersion` gates code paths; migrations are additive (new optional fields) and run lazily on read. A breaking change writes a new snapshot at the new version; old clients that see a higher version go read-only and ask to update.

### 2.3 Envelope format

One envelope carries one batch of Yjs updates (merged with `Y.mergeUpdates`), one snapshot, one inbox item or one vault record. **The byte layout is `packages/crypto/FORMATS.md` §3**; in outline:

```
header (plaintext, authenticated, signed):
  version, kind, flags, streamId (tree or account), deviceId, epoch, counter, prevHash, nonce
content (encrypted, padded):
  authorAccountId, createdAt, logHead (seq, hash), clientIds, stateVector, body
signature: Ed25519 by the device key over header and ciphertext
```

- Kinds: `update`, `snapshot`, `inbox`, `vault`, and `details-update`, `details-snapshot`, `details-inbox` under the details key.
- **Receivers** apply the rules of `crypto-design.md` §6.2 through `openTreeEnvelope`; they do not reimplement them.
- `counter` is consecutive per (kind, stream, device), starting at 1, and `prevHash` chains each envelope to the one before. **WP-06:** persist each stream's chain position in the same IndexedDB transaction as the outbox entry, and send in order from one tab (Web Locks).
- Size buckets: 512 B, 2 KB, 8 KB, 32 KB, 128 KB, then multiples of 128 KB.
- Snapshots are deflated before sealing (CompressionStream). Updates are not compressed; they are small and padding dominates.
- An inbox item that carries restricted fields is sent as `details-inbox`. A proposer without details access can only use the plain inbox, which every member reads; the app says so.

### 2.4 Sync protocol (Durable Object per tree)

1. Client opens a WebSocket to `/sync/:treeId` with its session. The Worker requires an exact `Origin`, checks the session and membership in D1, then forwards to the DO `tree:<treeId>` (hibernatable WebSockets). A member without details access is never sent details envelopes.
2. Client sends `hello { lastSeq, logSeq }` (messages and their binary frame: `packages/sync/src/protocol.ts`). The DO replies with a `log` message (entries after `logSeq` and every device certificate of the tree), then every envelope after `lastSeq` **including the device's own**, then `caught-up`, then live envelopes, the sender's own included. A `log` message always goes before the first envelope that depends on it. Clients process envelopes in `seq` order. A client with a gap sends `hello` again with `lastSeq: 0`. In the pilot every envelope is retained (§2.6), so `after lastSeq` is always complete.
3. Client sends `push { envelope }`. The DO verifies the Ed25519 signature with the device key on file (Workers' WebCrypto), then `checkEnvelopePush` from `@tawi/crypto/wire`: no rotation running, no hold on the account or device (§2.4.1), session device, tree, revocation, a certificate for the device under the identity the log records for the account (`logMembers`; `uncertified` otherwise, since every reader would refuse the envelope and the stream would jam), role and details access, **current** epoch, counter = previous + 1 and `prevHash` = `envelopeDigest` of the previous envelope of that (kind, device). It then assigns `seq`, stores the envelope, updates the stream's head, acks `{seq}`, and broadcasts. It never trusts `createdAt`.
4. Offline edits wait in an IndexedDB outbox. If an epoch changed while offline, the push is rejected with `epoch-stale` and the head of each of the device's streams. The client fetches the new keys and log and **seals its whole outbox again, in order** (`sealChain` from that head), because changing one envelope changes every later `prevHash`.
5. Membership changes that take nothing away go to D1 through the Worker, which notifies the DO. A change that needs a rotation goes through the DO (§2.4.1).
6. `seq` is one counter per tree for updates, snapshots and inbox items.
7. The vault object has no membership log: it checks pushes with `checkVaultPush` (own account, session device, not revoked, counter and chain).

#### 2.4.1 Rotation (review 2, F7; review 3, H1 and L4)

The DO runs every rotation, so that no push can slip in between the check of the cutoffs and the new epoch.

1. The owner syncs to the head, opens everything, and builds the request with `planRotation`, adding `seenSeq` (the last `seq` it processed) and `dropped` (streams it was shown and chose to leave behind; normally empty).
2. `POST /trees/:id/epochs`. The Worker authenticates, runs `checkLogAppend` over **all the entries of the request** (§4), verifies every signature it returns, checks that the signer is the session's account, and only then calls the DO.
3. **Hold first (L4).** The DO stores `rotationHolds(entries)` with an expiry `ROTATION_HOLD_MS` (2 minutes) from now. While held, pushes from those accounts and devices are refused with `held`, so a member being removed cannot keep moving `seenSeq`. The holds end when the rotation commits; after a refusal they stay until they expire, so the owner's retry succeeds. Only a request that passed step 2 places a hold.
4. The DO writes `rotating = {fromEpoch, requestHash}` to its storage. While it is set, pushes are refused with `rotating` (retry shortly) and a second rotation with a conflict. The flag is needed because the DO takes other messages while it awaits D1.
5. The DO runs `checkRotation`:
   - `seenSeq` equals the last `seq` it assigned;
   - each cutoff is a stored envelope of the closing epoch with that hash;
   - every stream with an envelope in the closing epoch (`streams` rows whose `epoch` is the current one) has a cutoff **at its newest envelope**, or is named in `dropped`.

   Otherwise it clears the flag and answers conflict; for the last rule the answer is `OmittedStreams` with `omittedStreams(...)`, which the owner's screen shows ("work from Njeri's phone would be lost"), offering to sync again or to drop it.
6. The DO applies one D1 batch with compare-and-set on the log position and `trees.current_epoch`: log entries, wraps, keyrings, membership rows, deletion of removed members' wraps. If the compare fails it clears the flag and answers conflict.
7. In one storage transaction the DO adopts epoch `e+1`; for every stream that had gone past its cutoff, sets the head back to the cutoff (or, for a stream with no cutoff in this rotation, to its last earlier one, else `CHAIN_START`) and marks the envelopes after it `cut_off`; and clears the flag. **It deletes no envelope** (H1). Cut-off envelopes are still sent to clients, which refuse them and warn when the author is still a member; they no longer count for `envelopeAt` or the stream heads. The DO then drops the sockets of removed members and revoked devices and tells the others to fetch the new epoch.
8. **After a restart with the flag set**, the DO reads `trees.current_epoch`: `e+1` means the batch committed, so it finishes step 7 from the stored log entry; otherwise it clears the flag. It accepts no push before that.

`seenSeq` can lose to a busy tree. The owner retries; WP-09 may add a short hold (an owner asks the DO to refuse pushes for up to 30 seconds while it syncs).

The server rules cannot stop a malicious server from leaving a stream out. Existing devices catch it: `ReplayGuard.conflicts` reports it.

### 2.5 Inbox stream

Same DO, separate table. Items are `InboxItem`s (§1) encrypted with the inbox subkey of the tree key, or of the details key for `details-inbox`. Status of a suggestion is derived by clients from the items (`suggestion` + later `review`/`withdraw`). The server sees only "account X posted an inbox item of bucket size S". Inbox items are not covered by snapshots, so the DO keeps them all; pruning them would show up as gaps.

**Suggestions from form links** (`source: 'form'`, crypto-design §7.1) and their reviews are always posted to `details-inbox`, never the main inbox, which every member reads. The app gives the details key to owners and editors only, so viewers do not receive them. `proposedBy` is the account that made the link; `evidence.name` is the name the relative typed, which nothing checks, and `evidence.text` their note. Readers ignore a `'form'` suggestion proposed by a viewer, or one with any change other than `addPerson`, `addUnion` or `addParentLink`. A keeper without details access cannot post an answer; it stays on the server until an owner grants access or its 30 days end.

**Invite records** (`invite`, `invite-closed`; crypto-design §7) go to `details-inbox` too, so viewers do not learn who was invited. They name no author: readers take the account whose device signed the envelope, and ignore the item unless that account is an owner now. Anyone with details access may post one. Apps from before these types ignore them, as they do any item they cannot decode.

### 2.6 Snapshots, compaction and retention

**Pilot (brief 32): nothing is pruned.** The DO keeps every update, inbox item and cut-off envelope, never calls `prunableUpdates`, and snapshots are only a cache. A new device may show a snapshot first but then applies every update from the start, so it never calls `ReplayGuard.startFromSnapshot`. This removes review 3's M4 (the owner's snapshot behind a pruned range being thrown away) and L1 (gaps and open-ended streams after a snapshot). **Fix both before pruning is switched on**: keep the newest owner snapshot of each kind until a later owner snapshot replaces it as the pruning bound, and start new devices from that one. The pruning bullets below describe that later state.

- Trigger: more than 1,000 updates or 2 MB of updates since the last snapshot, or right after a key rotation. The DO asks one connected owner if there is one, otherwise an editor (`please-snapshot`); any editor may also volunteer. The details document has its own snapshots, written by someone with details access.
- The snapshot body holds `Y.encodeStateAsUpdate(doc)` (GC on), its state vector and `coversSeq`. It is stored in R2 at `snap/<treeId>/<snapshotId>` and indexed in the DO, with whether its author was an owner.
- **Nothing in a snapshot feeds the acceptance state** (review 2, F2): no counters, no client-id owners. A client that starts from one calls `ReplayGuard.startFromSnapshot` for that document and receives every envelope after `coversSeq`. It also receives the head envelope of each stream it has no position for, which it verifies without applying (`skipTo`, then open), so that an owner can always record a cutoff for every stream. A snapshot may record stream positions of its own; use them only to reject the snapshot, never an envelope.
- Trust: a snapshot is signed only by its maker. Clients prefer owners' snapshots and label history from a snapshot as unverified (`crypto-design.md` §6.4).
- Defence against a bad snapshot (a malicious or buggy editor dropping data): a client that already has local state checks that the snapshot's state vector is at least its own for every `clientId`; if not, it refuses the snapshot, keeps syncing from updates, and reports it. The DO keeps covered updates for 30 days and the last three snapshots, so owners can roll back.
- Pruning (`prunableUpdates`): after 30 days, the DO deletes updates with `seq ≤ coversSeq` of the newest **owner's** snapshot that is at least 30 days old. Main updates go behind a main snapshot, details updates behind a details snapshot, inbox items never, and **the newest envelope of every stream is always kept**.

### 2.7 Sizes (measured)

The synthetic tree of 5,000 persons (two names, birth and death events, 7,780 parent links, 1,095 unions, random ids), Node on an M-series Mac. Not yet measured on a low-end Android phone.

| | Before WP-06 (one document) | Now (main + details) |
|---|---|---|
| Yjs state | 5.80 MB | 2.91 MB + 0.42 MB |
| Gzipped | 1.17 MB | 1.05 MB |
| Apply stored state | 165 ms | 59 ms |
| Decode and validate (`readTree`) | 237 ms | 177 ms |

A one-field edit is a 26 to 101 byte update, sealed into a 720 byte envelope (512 B bucket plus header, tag and signature). Publishing the whole tree takes 34 envelopes, none over 131 KB, about 5 MB with padding. The gzipped size is mostly the random ids.

### 2.8 Local storage (IndexedDB)

Every tree is also on the server from creation as a one-member tree, so this is a working copy, not the only copy. A family made on the phone before it was uploaded keeps writing here, and the engine takes over at the first upload: whatever was typed meanwhile is carried into the engine's documents and sent as ordinary updates.

| Store | Content | Encryption |
|---|---|---|
| `docs` | Yjs state per tree and the vault | `K_local` (crypto §2) |
| `outbox` | Unsent envelopes | Already encrypted |
| `keyring` | Tree and details key epochs, group keys | `K_local` |
| `search` | Serialised search index | `K_local` |
| `blobs` | Cached decrypted thumbnails | `K_local` |
| `device` | Device keypair | Wrapped by a non-extractable WebCrypto AES-GCM key |

Locking the app wipes `K_local` from memory; data at rest stays encrypted.

### 2.9 Blobs (R2)

Photos and documents are encrypted on the device with `crypto_secretstream_xchacha20poly1305` in 64 KB chunks, padded to Padmé sizes, and uploaded to R2 at `blob/<treeId>/<blobId>` through a Worker endpoint that checks `editor` role. The blob key, sealed under the tree key, lives only inside the encrypted `MediaAsset` record, next to the hash of the encrypted blob. A reader checks the hash before decrypting, so neither a viewer working with the server nor a removed member can swap a photo or certificate. Blob keys stay sealed under the tree key rather than raw: everyone who reads the document holds the tree key anyway, and moving a photo to another tree is open, then reseal. Downloads check `viewer` role. An upload first reserves its row in D1 (`pending_since`), then stores the file, then clears `pending_since`. A download ignores a pending row. If an upload fails, the Worker removes its row and file, or the next upload to that family removes them after 15 minutes. The reservation also enforces the limits: 150 kB per file, 100 MB per family, and 500 uploads per account in 24 hours. Thumbnails (max 512 px) are separate blobs so the tree view never downloads originals.

**Deleting.** The server cannot read the tree, so an editor's phone lists the family's blobs (`GET /api/trees/:treeId/blobs`) and says which ones nothing in the tree points to and which are back in use (`POST …/blobs/marks`). An unused blob gets `deleted_at`; the Worker's 30-minute cron deletes it after 30 days. Until then it still downloads and counts toward the 100 MB, and marking it in use again clears `deleted_at`. The rules lean towards keeping a photo:

- A phone marks blobs unused only when it is fully synced, has details access, can read every record, and has no sync warning or refused change. Any synced editor's phone may mark one in use.
- The server ignores an unused mark on a blob less than a day old, and a blob marked both ways is kept.
- The job first makes the row pending, so a blob cannot come back into use while its file is being deleted.
- If a photo in the tree has lost its files anyway, an editor's phone that still has its own copy uploads it again.

A phone drops its own copy of a removed photo once the server's is gone.

## 3. Server-side schema (D1)

### 3.1 DDL

```sql
-- Identity -----------------------------------------------------------------
CREATE TABLE accounts (
  id               TEXT PRIMARY KEY,            -- random, base32
  login_hash       BLOB UNIQUE,                 -- HMAC-SHA256(server pepper, normalised email/phone); NULL for passkey-only accounts
  sign_pk          BLOB NOT NULL,               -- Ed25519 identity public key (32 B); never served to other accounts
  box_pk           BLOB NOT NULL,               -- X25519 identity public key (32 B); never served to other accounts
  key_bundle       BLOB NOT NULL,               -- identity secret keys encrypted under the user master key
  key_bundle_ver   INTEGER NOT NULL DEFAULT 1,  -- rises with every master key rotation (compare-and-set)
  created_at       INTEGER NOT NULL,
  deleted_at       INTEGER
);

CREATE TABLE password_logins (
  account_id       TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  kdf_salt         BLOB NOT NULL,               -- exactly 16 B
  kdf_opslimit     INTEGER NOT NULL,            -- 3..16
  kdf_memlimit     INTEGER NOT NULL,            -- 64..512 MiB, a multiple of 1024
  auth_verifier    BLOB NOT NULL,               -- SHA-256 of the authKey the client sends
  wrapped_umk      BLOB NOT NULL,               -- user master key wrapped by the password key
  failed_count     INTEGER NOT NULL DEFAULT 0,  -- failed logins since the last success, per account
  locked_until     INTEGER,                     -- back-off after repeated failures
  updated_at       INTEGER NOT NULL
);

CREATE TABLE passkeys (
  credential_id    BLOB PRIMARY KEY,
  account_id       TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  public_key       BLOB NOT NULL,               -- COSE key for WebAuthn assertions
  sign_count       INTEGER NOT NULL DEFAULT 0,
  wrapped_umk      BLOB,                        -- NULL if the authenticator has no PRF
  created_at       INTEGER NOT NULL,
  last_used_at     INTEGER
);
CREATE INDEX passkeys_account ON passkeys(account_id);

CREATE TABLE recovery_kits (
  account_id       TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  kit_id           BLOB NOT NULL,               -- 16 B derived from the kit, used to look the kit up
  auth_verifier    BLOB NOT NULL,               -- SHA-256 of the kit's authKey
  wrapped_umk      BLOB NOT NULL,
  created_at       INTEGER NOT NULL
);
CREATE UNIQUE INDEX recovery_kits_kit_id ON recovery_kits(kit_id);

CREATE TABLE recovery_sets (                    -- one current set per account
  account_id       TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  set_id           TEXT NOT NULL UNIQUE,        -- new on every recovery or trustee change
  generation       INTEGER NOT NULL,            -- must rise with every new set
  threshold        INTEGER NOT NULL CHECK (threshold >= 3),
  delay_seconds    INTEGER NOT NULL,            -- chosen by the owner, default 72 h (brief 20, 28)
  wrapped_umk      BLOB NOT NULL,               -- user master key wrapped by the social unlock key
  created_at       INTEGER NOT NULL
);

CREATE TABLE recovery_shares (
  account_id       TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  set_id           TEXT NOT NULL REFERENCES recovery_sets(set_id) ON DELETE CASCADE,
  trustee_id       TEXT NOT NULL REFERENCES accounts(id),
  sealed_share     BLOB NOT NULL,               -- owner-signed share record sealed to the trustee's box key
  created_at       INTEGER NOT NULL,
  PRIMARY KEY (set_id, trustee_id)
);

CREATE TABLE recovery_requests (
  id               TEXT PRIMARY KEY,
  account_id       TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  set_id           TEXT NOT NULL,               -- the server fills in the current set
  ephemeral_pk     BLOB NOT NULL,               -- X25519 key of the new device
  proof_hash       BLOB NOT NULL,               -- SHA-256 of the requester's proof; needed to collect
  status           TEXT NOT NULL CHECK (status IN ('waiting','ready','cancelled','completed','expired')),
  created_at       INTEGER NOT NULL,
  release_after    INTEGER NOT NULL             -- created_at + the set's delay_seconds
);
CREATE INDEX recovery_requests_account ON recovery_requests(account_id, created_at);

CREATE TABLE recovery_responses (
  request_id       TEXT NOT NULL REFERENCES recovery_requests(id) ON DELETE CASCADE,
  trustee_id       TEXT NOT NULL,               -- must be a trustee of the request's set
  resealed_share   BLOB NOT NULL,               -- share record re-sealed to ephemeral_pk
  created_at       INTEGER NOT NULL,
  PRIMARY KEY (request_id, trustee_id)
);

CREATE TABLE recovery_cancellations (           -- trustee cancellations; two cancel the request
  request_id       TEXT NOT NULL REFERENCES recovery_requests(id) ON DELETE CASCADE,
  trustee_id       TEXT NOT NULL,
  created_at       INTEGER NOT NULL,
  PRIMARY KEY (request_id, trustee_id)
);

CREATE TABLE webauthn_challenges (              -- single use, short lived
  challenge_hash   BLOB PRIMARY KEY,
  account_id       TEXT,                        -- NULL for a sign-in
  expires_at       INTEGER NOT NULL
);

CREATE TABLE account_emails (                   -- security notices only (brief 28); optional
  account_id       TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  email            TEXT NOT NULL,
  verified_at      INTEGER
);

CREATE TABLE devices (                          -- revoked rows are kept: old envelopes still need the certificate
  id               TEXT PRIMARY KEY,
  account_id       TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  sign_pk          BLOB NOT NULL,               -- Ed25519 device key
  created_at       INTEGER NOT NULL,
  last_seen_day    INTEGER,                     -- day granularity only
  revoked_at       INTEGER
);
CREATE INDEX devices_account ON devices(account_id);

CREATE TABLE device_certificates (              -- every certificate is kept (review 2, F4)
  device_id        TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  identity_pk      BLOB NOT NULL,               -- the identity signing key that signed it
  certificate      BLOB NOT NULL,               -- identity signature over (device id, sign_pk, created_at)
  created_at       INTEGER NOT NULL,
  PRIMARY KEY (device_id, identity_pk)
);

CREATE TABLE account_identities (               -- every identity the account has had; accounts holds the current one
  account_id       TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  sign_pk          BLOB NOT NULL,
  box_pk           BLOB NOT NULL,
  created_at       INTEGER NOT NULL,
  retired_at       INTEGER,
  PRIMARY KEY (account_id, sign_pk)
);

CREATE TABLE account_vaults (                   -- one sealed record per account (migration 0006)
  account_id       TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  version          INTEGER NOT NULL,            -- the number bound into the ciphertext; writes are compare-and-set on it
  sealed           BLOB NOT NULL,               -- format 11: each tree's newest verified log head, sealed with K_vault (crypto-design 6.1.1)
  updated_at       INTEGER NOT NULL
);

CREATE TABLE alert_state (                      -- when each alert email kind was last sent (migration 0008)
  kind             TEXT PRIMARY KEY,            -- a fixed word such as server_errors
  sent_at          INTEGER NOT NULL
);

CREATE TABLE sessions (
  token_hash       BLOB PRIMARY KEY,            -- SHA-256 of the session token
  account_id       TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  device_id        TEXT REFERENCES devices(id) ON DELETE CASCADE, -- NULL only for kind 'enrolment'
  kind             TEXT NOT NULL CHECK (kind IN ('full','enrolment')), -- enrolment: register one device, then spent
  created_at       INTEGER NOT NULL,
  expires_at       INTEGER NOT NULL
);

-- Trees and access ---------------------------------------------------------
CREATE TABLE trees (
  id               TEXT PRIMARY KEY,
  created_by       TEXT NOT NULL REFERENCES accounts(id),
  current_epoch    INTEGER NOT NULL DEFAULT 1,
  created_at       INTEGER NOT NULL,
  deleted_at       INTEGER
);

CREATE TABLE tree_members (
  tree_id          TEXT NOT NULL REFERENCES trees(id) ON DELETE CASCADE,
  account_id       TEXT NOT NULL REFERENCES accounts(id),
  role             TEXT NOT NULL CHECK (role IN ('owner','editor','viewer')),
  details          INTEGER NOT NULL DEFAULT 0,  -- may read and write the details document
  added_at         INTEGER NOT NULL,
  PRIMARY KEY (tree_id, account_id)
);
CREATE INDEX tree_members_account ON tree_members(account_id);

CREATE TABLE tree_group_grants (
  tree_id          TEXT NOT NULL REFERENCES trees(id) ON DELETE CASCADE,
  group_id         TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  role             TEXT NOT NULL CHECK (role IN ('editor','viewer')),
  added_at         INTEGER NOT NULL,
  PRIMARY KEY (tree_id, group_id)
);

CREATE TABLE tree_key_wraps (
  tree_id          TEXT NOT NULL REFERENCES trees(id) ON DELETE CASCADE,
  epoch            INTEGER NOT NULL,
  scope            TEXT NOT NULL CHECK (scope IN ('main','details')),
  recipient_kind   TEXT NOT NULL CHECK (recipient_kind IN ('account','group')),
  recipient_id     TEXT NOT NULL,
  wrapped_key      BLOB NOT NULL,               -- crypto_box_seal(key, recipient box_pk)
  created_at       INTEGER NOT NULL,
  PRIMARY KEY (tree_id, epoch, scope, recipient_kind, recipient_id)
);

CREATE TABLE tree_keyrings (                   -- all earlier epoch keys, encrypted under the current epoch key
  tree_id          TEXT NOT NULL REFERENCES trees(id) ON DELETE CASCADE,
  epoch            INTEGER NOT NULL,
  scope            TEXT NOT NULL CHECK (scope IN ('main','details')),
  sealed_keyring   BLOB NOT NULL,
  PRIMARY KEY (tree_id, epoch, scope)
);

CREATE TABLE membership_log (                  -- signed, hash-chained; see crypto-design §6.1
  stream_kind      TEXT NOT NULL CHECK (stream_kind IN ('tree','group')),
  stream_id        TEXT NOT NULL,
  seq              INTEGER NOT NULL,            -- compare-and-set: head + 1
  entry            BLOB NOT NULL,               -- the whole signed entry (FORMATS.md §4), plaintext
  entry_hash       BLOB NOT NULL,               -- SHA-256, the next entry's prevHash
  signer_device_id TEXT NOT NULL REFERENCES devices(id),
  created_at       INTEGER NOT NULL,
  PRIMARY KEY (stream_kind, stream_id, seq)
);

-- Groups -------------------------------------------------------------------
CREATE TABLE groups (
  id               TEXT PRIMARY KEY,
  created_by       TEXT NOT NULL REFERENCES accounts(id),
  current_epoch    INTEGER NOT NULL DEFAULT 1,
  box_pk           BLOB NOT NULL,               -- X25519 group key for the current epoch
  sealed_profile   BLOB NOT NULL,               -- group name/description, encrypted under the group key
  created_at       INTEGER NOT NULL
);

CREATE TABLE group_members (
  group_id         TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  account_id       TEXT NOT NULL REFERENCES accounts(id),
  role             TEXT NOT NULL CHECK (role IN ('admin','member')),
  added_at         INTEGER NOT NULL,
  PRIMARY KEY (group_id, account_id)
);

CREATE TABLE group_key_wraps (
  group_id         TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  epoch            INTEGER NOT NULL,
  account_id       TEXT NOT NULL,
  wrapped_secret   BLOB NOT NULL,               -- crypto_box_seal(group secret, member box_pk)
  PRIMARY KEY (group_id, epoch, account_id)
);

-- Invites ------------------------------------------------------------------
CREATE TABLE invites (
  id               TEXT PRIMARY KEY,            -- public part of the link
  target_kind      TEXT NOT NULL CHECK (target_kind IN ('tree','group')),
  target_id        TEXT NOT NULL,
  role             TEXT NOT NULL,
  created_by       TEXT NOT NULL REFERENCES accounts(id),
  proof_hash       BLOB NOT NULL,               -- hash of the proof derived from the fragment secret
  failed_proofs    INTEGER NOT NULL DEFAULT 0,  -- the invite is revoked at 10
  sealed_payload   BLOB NOT NULL,               -- inviter identity + (view-link mode only) tree key, encrypted under the link key
  mode             TEXT NOT NULL CHECK (mode IN ('join','view')),
  requires_approval INTEGER NOT NULL DEFAULT 1,
  max_uses         INTEGER NOT NULL DEFAULT 1,
  uses             INTEGER NOT NULL DEFAULT 0,
  expires_at       INTEGER NOT NULL,
  revoked_at       INTEGER,
  created_at       INTEGER NOT NULL
);

CREATE TABLE invite_redemptions (
  invite_id        TEXT NOT NULL REFERENCES invites(id) ON DELETE CASCADE,
  account_id       TEXT NOT NULL REFERENCES accounts(id),
  binding_mac      BLOB NOT NULL,               -- MAC over the invitee's public keys, keyed by the link secret
  signature        BLOB,                        -- the invitee's, with the link's signing key; null from an app too old to sign
  status           TEXT NOT NULL CHECK (status IN ('pending','approved','declined')),
  created_at       INTEGER NOT NULL,
  decided_at       INTEGER,
  PRIMARY KEY (invite_id, account_id)
);

-- Blobs --------------------------------------------------------------------
CREATE TABLE blobs (
  id               TEXT PRIMARY KEY,
  tree_id          TEXT NOT NULL REFERENCES trees(id) ON DELETE CASCADE,
  padded_bytes     INTEGER NOT NULL,
  uploaded_by      TEXT NOT NULL REFERENCES devices(id),
  created_at       INTEGER NOT NULL,
  deleted_at       INTEGER,
  pending_since    INTEGER                      -- NULL once the file is in R2 (migration 0013)
);
CREATE INDEX blobs_tree ON blobs(tree_id);
CREATE INDEX blobs_pending ON blobs(tree_id) WHERE pending_since IS NOT NULL;
CREATE INDEX blobs_uploader ON blobs(uploaded_by, created_at);

-- Form links: "Ask for their side" (migrations 0010 and 0011) --------------
CREATE TABLE form_links (
  id               TEXT PRIMARY KEY,
  tree_id          TEXT NOT NULL REFERENCES trees(id) ON DELETE CASCADE,
  created_by       TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  token_hash       BLOB NOT NULL UNIQUE,        -- SHA-256 of the token in the link
  expires_at       INTEGER NOT NULL,            -- 14 days after creation; no answer is taken after this
  created_at       INTEGER NOT NULL,
  sealed_record    BLOB                         -- format 15: link secret key, tree and person, sealed with K_vault; NULL for links made before 0011
);
CREATE INDEX form_links_created_by ON form_links(created_by);

CREATE TABLE form_answers (                     -- the drop box
  id               TEXT PRIMARY KEY,
  link_id          TEXT NOT NULL REFERENCES form_links(id) ON DELETE CASCADE,
  sealed_payload   BLOB NOT NULL,               -- format 14: sealed to the link's public key, at most 64 KiB
  created_at       INTEGER NOT NULL
);
CREATE INDEX form_answers_link ON form_answers(link_id);

CREATE TABLE form_photos (                      -- migration 0014; files in R2 at form/<link id>/<id>
  id               TEXT PRIMARY KEY,
  link_id          TEXT NOT NULL,               -- not a foreign key: the row stays until its file is deleted
  answer_id        TEXT,                        -- NULL until an answer claims it
  stored           INTEGER NOT NULL DEFAULT 0,  -- 1 once the whole file is in R2
  created_at       INTEGER NOT NULL
);
CREATE INDEX form_photos_link ON form_photos(link_id);
CREATE INDEX form_photos_answer ON form_photos(answer_id);
```

**Form link rules** (`apps/api/src/handlers/forms.ts`). The server never writes to the tree.

- Only an owner or editor of the tree can make a link. Only the account that made it can collect its answers (while still an owner or editor), delete them or cancel it.
- Submitting needs no account. It is limited to 10 tries a minute per address and per token. An unknown, a cancelled and an expired link get the same `NotFound`.
- A link holds at most 5 answers at a time; a sixth gets `Conflict`. Deleting a collected answer frees its place.
- Sending a photo needs no account and has the same rate limits. A photo is at most 150 KiB; a link holds at most 15, and all of one account's links 60. The sender gets back only an id; only whoever may collect the answer can download the photo.
- An answer must claim a photo within an hour. Photos are deleted with their answer, when their link is cancelled, and, if no answer claimed them, after two hours or when the link expires.
- The keeper's phone deletes an answer once its suggestion is in the family inbox, or, if it came with photos, once it is decided on. Otherwise the answer is kept **30 days from when it was sent**, even if its link has expired, and then deleted.
- An expired link is deleted once it has no answers. Cancelling deletes the link and its answers at once, and so does removing its maker from the tree or making them a viewer. Both deletions on age run on the Worker's 30-minute cron.

### 3.2 Durable Object storage (SQLite inside each DO)

```sql
-- DO "tree:<treeId>" and "vault:<accountId>". `seq` comes from one counter across the three tables.
CREATE TABLE streams   (device_pk BLOB NOT NULL, kind TEXT NOT NULL, counter INTEGER NOT NULL, hash BLOB NOT NULL,
                        epoch INTEGER NOT NULL, PRIMARY KEY (device_pk, kind));  -- the head of each chain
-- Plus in key-value storage: current_epoch, last_seq, `rotating` while a rotation runs, and the
-- rotation holds with their expiry (§2.4.1).
CREATE TABLE updates   (seq INTEGER PRIMARY KEY AUTOINCREMENT, epoch INTEGER NOT NULL, device_id TEXT NOT NULL,
                        envelope BLOB NOT NULL, padded_bytes INTEGER NOT NULL, received_at INTEGER NOT NULL,
                        cut_off INTEGER NOT NULL DEFAULT 0);  -- left behind by a rotation; kept
CREATE TABLE snapshots (id TEXT PRIMARY KEY, epoch INTEGER NOT NULL, covers_seq INTEGER NOT NULL, r2_key TEXT NOT NULL,
                        padded_bytes INTEGER NOT NULL, device_id TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE inbox     (seq INTEGER PRIMARY KEY AUTOINCREMENT, epoch INTEGER NOT NULL, device_id TEXT NOT NULL,
                        envelope BLOB NOT NULL, padded_bytes INTEGER NOT NULL, received_at INTEGER NOT NULL,
                        cut_off INTEGER NOT NULL DEFAULT 0);
```

### 3.3 Every field the server can see, and why

| Field | Where | Why the server needs it | What it reveals |
|---|---|---|---|
| `accounts.id` | D1 | Route and authorise | Nothing by itself |
| `accounts.login_hash` | D1 | Find the account at password login | Whether a guessed email/phone has an account (HMAC needs the pepper, so a DB leak alone does not reveal emails) |
| `sign_pk`, `box_pk` | D1 | Others wrap keys to them; signatures checked | Nothing |
| `key_bundle`, all `wrapped_*`, `sealed_*` | D1 | Stored for the client | Ciphertext only; sizes padded |
| `kdf_salt`, limits, `auth_verifier` | D1 | Password login | Allows an offline guessing attack on the password if D1 leaks (mitigated by Argon2id cost; see threat model) |
| Passkey `credential_id`, `public_key`, `sign_count`, `prf_salt` | D1 | WebAuthn login | Authenticator identity (not the person) |
| Recovery `trustee_id`, `threshold`, `delay_seconds` | D1 | Route shares to trustees; run the release gate | **Who trusts whom**: a strong hint of family ties |
| Recovery request status and times, request key | D1 | Run the cancel window; trustees need the key | That a recovery is in progress |
| `account_emails.email` | D1 | Security notices (brief 28) | The person's email address. Used for nothing else; emails never contain tree data or key material |
| `devices.*`, `device_certificates.*` | D1 | Device revocation, signature checks | Number of devices; last-seen day |
| `account_identities.*` | D1 | Verify old certificates | How often identity keys were replaced |
| `recovery_cancellations` | D1 | Cancel rule | Which trustee objected |
| `sessions.*` | D1 | Authentication | Login times |
| `trees.id`, `created_by`, `current_epoch`, times | D1 | Route, authorise, enforce epoch | Tree age; how often members are removed (epoch count) |
| `tree_members` (account, role, time) | D1 | Enforce read/write rights (BRIEF 1) | **The membership graph**: who shares a tree with whom |
| `tree_group_grants`, `group_members` | D1 | Same, for groups | Group membership graph |
| `tree_key_wraps` recipients and epochs | D1 | Deliver keys | Same as membership |
| `membership_log` entries | D1 | Let clients verify roles and keys; server enforces the same facts | Same as `tree_members`, plus history of role changes, member public keys, device revocations, and at each rotation how much each device wrote |
| `tree_members.details` | D1 | Decide who receives details envelopes | Who may see living people's details |
| `invites` target, role, counts, expiry, mode | D1 | Enforce single use, expiry, approval | That someone invited someone to a tree; not who, until redeemed |
| `invite_redemptions` | D1 | Approval queue | Who joined through which invite |
| `blobs` tree, padded size, uploader, time | D1 | Quotas, access checks, deletion | Rough count and size of photos per tree |
| `form_links` tree, creator, token hash, times | D1 | Accept answers, check rights, expire | That a keeper asked a relative something, and when; not whom, or about which person |
| `form_links.sealed_record` | D1 | Let the keeper's other phones collect | Ciphertext only |
| `form_answers` sealed bytes and time | D1 | Hold an answer until the keeper's phone collects it | How many answers came, when, and their padded size |
| `form_photos` ids and times, and sealed files | D1, R2 | Hold a photo until the keeper decides on it | How many photos came, when, and their padded size |
| Envelope header (`kind`, `epoch`, `deviceId`, `nonce`) and padded size, `received_at` | DO | Ordering, signature check, role check | **Activity timing and volume** per tree and per device |
| IP address, user agent, request times | Cloudflare edge logs | Operating the service | Rough location; set log retention to the minimum (see threat model) |

Not visible to the server, including anything a relative types into a form link: names, dates, places, relationships, notes, photos, tree titles, group names, display names, which persons are linked across trees, search queries, match results, relationship results.

---

## Decisions needed

1. **CRDT library.** Recommendation: Yjs (§2.1).
2. **Login identifier.** Recommendation: passkey-first accounts need none; a password login uses email or phone stored only as a keyed HMAC. The server never sends email, so there is no "forgot password" email (recovery is in `crypto-design.md`).
3. **Update retention after snapshot.** Recommendation: 30 days, last three snapshots kept. Longer gives better rollback after vandalism, at more storage.
4. **Tombstones vs hard delete.** Recommendation: tombstones in the document, with an owner-only "purge" that writes a new snapshot without the record (needed for "remove me from this tree" requests by living people).

## Objections

None. BRIEF 8's Durable-Objects-per-tree model fits well: the DO is a natural ordering point and fan-out hub, and its SQLite storage holds the update log.

## 4. Recovery rules for the Worker (WP-08)

The cryptography does not depend on these rules to keep keys secret, but the owner's chance to refuse does.

**Sessions (brief 28, WP-08).** Both sessions travel in HttpOnly, Secure, SameSite=Strict cookies, never in a response body. State-changing requests need the `x-tawi-request` header. An enrolled device gets a new full session from `POST /api/sessions/device` by signing a single-use challenge with its device key. Tables added by `0003_accounts.sql` beside those above: `auth_failures` (guessing limits) and `device_pairings`.

**Pilot (brief 32).** Trusted-relative recovery is routed again (migration 0008, trusted-recovery.md). Not built and not routed: editor invites (`mayCreateInvite`: owners only), view links (`mode: 'view'` is a bad request) and in-place identity change (`checkLogAppend` and readers refuse `identity changed`). The first four bullets below apply once trusted-relative recovery returns.

- **Release gate.** `collect` returns the resealed shares, the wrapped UMK, the key bundle and an enrolment session only when `responses` from distinct trustees of the request's set ≥ threshold, now ≥ `release_after` and the status is not `cancelled` or `expired`. It checks `SHA-256(proof)` in constant time first. Before that it says only how many responded and when release is possible.
- **Requests are unauthenticated.** Limit them per client address (for example 3 a day) with a higher ceiling per account (for example 10 a day), answer unknown logins and account ids with a plausible response, and tell every device of the account and its email at once. A stranger with several addresses can still use up an account's ceiling and delay a real recovery; support can reset it.
- **Cancel** (`recoveryCancelled`): one call from any device of the account cancels; a trustee's call adds a row to `recovery_cancellations`, and two distinct trustees of the set cancel.
- **`configureSocial`** refuses a `generation` that is not higher than the current one, and the same trustee twice.
- **`configureSocial`** replaces the set, its wrap, its shares and all open requests in one batch.
- **After a completed recovery** the client rotates the master key, replaces its identity and makes a new set (crypto-design §5, §9.1); the server marks the request `completed`.
- **Master key rotation** (`PUT /accounts/me/master-key`, review 3 M5) replaces the account's keys, so a session is not enough. The Worker answers `Forbidden` unless **both** hold:
  - `proof` is fresh: a passkey assertion for a credential of this account, with user verification, over a single-use challenge from `passkeyOptions` issued in the last 5 minutes; or the password `authKey` (against `auth_verifier`, counting failures); or the recovery kit `authKey`.
  - `identitySignature` verifies, with the account's **current** `sign_pk`, over `masterKeyRotationMessage(accountId, request)` from `@tawi/crypto/wire` (the client signs with `signMasterKeyRotation`), so the whole request is covered.

  Then one batch with compare-and-set on `key_bundle_ver`: new bundle, public keys, wraps; the replaced keys stay in `account_identities`; wraps not listed are deleted; other sessions end. Email the account afterwards. **The app shows a new identity QR or safety code only after this call has succeeded** (review 3, M2). `configureSocial` gets the same two checks when it returns.
- **Devices and certificates** (review 3, M1): `enrol` and `certify` apply `checkDeviceRegistration` from `@tawi/crypto/wire`: the certificate names the **signed-in account**, and neither its device id nor its device key is registered to another account (or the key to another id). A unique index on `devices.sign_pk` settles races. The signature must verify under an identity in `account_identities` for that account; `certify` needs a registered, unrevoked device. A certificate is never deleted while its device exists.
- **Log appends** (`checkLogAppend` from `@tawi/crypto/wire`, for tree creation, `appendMembershipLog`, invite approval and rotations; review 3, M3). It takes the stored entries and **all the entries of the request**, runs the same state machine as every reader (`log-state.ts`: tree, position, chain, owner, revocation, duplicate members, commitments, epochs, a rotation for every removal, no `identity changed` in the pilot), and returns the signatures the Worker must verify with WebCrypto. Verify them all, then store all the entries or none, with compare-and-set on the log position. The signer must be the session's account. `appendMembershipLog` refuses a `key rotated` entry, which only the Durable Object may apply. The certificate is checked against the identity the **log** records for the signer, not `accounts.sign_pk`: a device writes under the old identity until the member is removed and added again.
- **Invites:** in the pilot only owners create them (`mayCreateInvite`), in join mode. Removing or demoting a member revokes their pending invites. `GET /invites/:id/redemptions` is for the invite's creator only; `GET /trees/:id/newcomers` shows every owner who is waiting, with the newcomer's signature and without the MACs. Any owner of the tree may decide. After the pilot: editors create join invites (role at most their own), owners create view links.
- **Device pairing** (the QR flow, brief 28): a pairing record holds only the request id, `SHA-256(deviceLinkProof)` and the sealed box. The new phone creates it before it shows the code (an id is taken once). It accepts one answer, requires a full session of the account to write it, and is deleted after 2 minutes. The new phone's public key is never sent to the server. **Collecting needs the proof**, compared in constant time: the request id is in the QR code, so someone who photographed it must get nothing, least of all an enrolment session. Collecting returns the box, the key bundle and an enrolment session, so the phone can show whose account it is before using it. A successful pairing notifies every device and the account email.


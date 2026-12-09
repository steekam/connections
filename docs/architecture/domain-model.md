# Domain model

Status: proposal from the architecture worker. Reads with `data-schema.md` (storage), `crypto-design.md` (keys) and `search-and-matching.md` (matching). Follows BRIEF decisions 1–11.

## Summary of decisions in this file

1. Six bounded contexts. **Trees & Genealogy** is the core domain; everything else serves it.
2. A tree is one encrypted, synced document. Inside it, `Person`, `Union` and `ParentLink` are separate aggregates so that concurrent edits by different relatives rarely touch the same record.
3. A union joins exactly **two** people. Polygamy is several unions that share one partner, ordered by an optional `rank` ("first wife"). Pairwise unions keep the relationship calculator simple and match GEDCOM.
4. A child links to each parent with its own `ParentLink` and type. A child may have zero, one, two or more links; only two may be `biological`.
5. Because the document is a CRDT, two offline edits can merge into a state that breaks a rule (three biological parents, a cycle). Rules are therefore split into **hard rules** (the command refuses) and **merge checks** (the app shows a "please review" card). Nothing is ever silently dropped.
6. Every change that does not come straight from an editor's own hands goes through one path: **Suggestion → Review → Apply** (BRIEF 11). Viewer corrections, same-person links (BRIEF 9), imports and future voice entry all use it.
7. A same-person link is a `SameAsProposal`: private to the proposer until an editor of each tree approves it into that tree.

---

## 1. Bounded contexts and context map

| Context | Responsibility | Runs where | Key aggregates |
|---|---|---|---|
| Identity & Accounts | Sign-up, unlock, devices, recovery | Client + server | `Account`, `Device`, `RecoverySetup` |
| **Trees & Genealogy** (core) | People, unions, parent links, dates, places, sources | Client only (server stores ciphertext) | `Tree`, `Person`, `Union`, `ParentLink`, `Place`, `Source`, `Suggestion` |
| Sharing & Access | Members, roles, invites, groups, key epochs | Client + server | `TreeMembership`, `Invite`, `Group`, `KeyEpoch` |
| Discovery & Matching | Search, same-person candidates, relationship finder | Client only | `PersonalVault`, `SameAsProposal`, `MatchCandidate` (read model), `MergedGraph` (read model) |
| Media | Photos, documents, audio, thumbnails | Client + R2 (ciphertext) | `MediaAsset` |
| Printing | Chart templates, layout, PDF export | Client only | `PrintTemplate`, `PrintJob` |

Billing is out of scope (BRIEF 10).

```
 Identity & Accounts ──(identity keys, device certs)──▶ Sharing & Access
        │  Open Host Service                                   │ supplies tree keys, roles
        ▼                                                      ▼
   Media ◀──shared kernel: MediaRef──▶ TREES & GENEALOGY ◀── Suggestion inbox ── Discovery & Matching
                                             │                                   (Anti-Corruption Layer:
                                             ▼                                    builds MergedGraph from
                                         Printing (conformist, read-only)         many trees + links)
```

- **Sharing → Trees**: Trees conforms to Sharing's key epochs and roles; it never manages keys itself.
- **Discovery → Trees**: Discovery reads decrypted trees through an anti-corruption layer that maps each tree's `PersonId` to a global `PersonRef = (treeId, personId)`. Discovery writes back only through Suggestions.
- **Printing** reads the tree and media; it writes nothing.

## 2. Ubiquitous language

| Term | Meaning |
|---|---|
| Tree | One family's shared document. Has owners, editors and viewers. Not literally a tree: a graph. |
| Person | Anyone recorded in a tree, living or dead, including placeholders ("unknown father of Ann and Ben"). |
| Union | A partnership between two people: marriage (civil, religious, customary), cohabitation, engagement, or unknown. |
| Parent link | "X is Y's parent", with a type: biological, adopted, step, foster, guardian, unknown. |
| Placeholder | A person with no name, created only to group children who share an unknown parent. |
| Suggestion | A proposed change set waiting for an editor to review. |
| Same-person link | An assertion that person P in tree A and person Q in tree B are the same human. |
| Keeper / Elder / Viewer | Product roles from the BRIEF. Map to access roles below. |

## 3. Trees & Genealogy (core)

### 3.1 Aggregates

**`Tree`** (root of the document; one per tree)
- `treeId`, `title` (encrypted like everything else), `rootPersonId?` (default view), `settings` (name display order, default calendar, living-person privacy rule), `schemaVersion`.
- Invariant: `schemaVersion` only increases.

**`Person`**
- `personId` (random 128-bit, base32), `names: Map<NameId, PersonName>`, `primaryNameId`, `sex`, `gender?`, `lifeStatus`, `events: Map<EventId, LifeEvent>`, `facts` (occupation, clan, age-set, religion…), `noteIds`, `mediaRefs`, `citations`, `isPlaceholder`, `createdBy`, `updatedAt`.
- Hard rules: at least one name unless `isPlaceholder`; `primaryNameId` points to an existing name; at most one `birth` and one `death` event (others: baptism, initiation, burial, migration, residence…).
- Merge checks: death before birth; `lifeStatus = living` but a death event exists; born > 120 years ago and marked living.

**`Union`**
- `unionId`, `partnerA`, `partnerB`, `kind` (`marriage-civil | marriage-religious | marriage-customary | cohabitation | engagement | unknown`), `status` (`ongoing | separated | divorced | widowed | annulled | unknown`), `start?: FuzzyDate`, `end?: FuzzyDate`, `rankForA?`, `rankForB?` (1 = first wife/husband in that person's unions), `place?`, `citations`.
- Hard rules: `partnerA ≠ partnerB`; both persons exist. No rule against concurrent unions (BRIEF 6). Same pair may have several unions (married, divorced, remarried).
- Merge checks: `end < start`; union starts after a partner's death.

**`ParentLink`**
- `linkId`, `childId`, `parentId`, `type` (`biological | adopted | step | foster | guardian | unknown`), `unionId?` (the union the child belongs to, used to group a polygamous household's children by mother), `start?`, `end?` (for foster/guardian periods), `confidence` (`confirmed | probable | possible`), `citations`.
- Hard rules: `childId ≠ parentId`; at most two `biological` links per child; adding the link must not make the child their own ancestor over `biological | adopted | unknown` edges; no duplicate `(childId, parentId, type)`.
- Merge checks: a third biological parent (two devices each added one offline); a cycle; parent born less than 10 years before child.
- A child with one known parent is normal. If two children share one known parent and an unknown other parent who is the same person, the keeper creates a placeholder person so the calculator can call them full siblings.

**`Place`**: `placeId`, `name`, `kind` (country, county, village, parish…), `parentPlaceId?`, `altNames[]` (historical or other-language names), `geo?: {lat, lon, precisionKm}`. Invariant: no cycle in `parentPlaceId`.

**`Source`** and **`Citation`**: `Source {sourceId, title, kind (oral, document, certificate, register, book, web), author?, date?, mediaRefs}`; `Citation {sourceId, detail?, quality (primary | secondary | hearsay)}` as a value object on persons, unions, links and events. "Told by grandmother Njeri, 2026" is an oral source.

**`Note`**: `noteId`, rich text, `about: PersonId | UnionId | TreeId`, `author`, `createdAt`.

**`Suggestion`** (see §4).

### 3.2 Value objects

**`PersonName`** — one name record; a person can hold many (birth name, married name, baptismal name, nickname).
```
PersonName = {
  parts: NamePart[]            // ordered as written
  kind: 'birth' | 'married' | 'baptismal' | 'religious' | 'nickname' | 'alias' | 'clan' | 'initiation' | 'other'
  script?: string              // ISO 15924, e.g. 'Latn', 'Ethi', 'Hans'
  lang?: string                // BCP 47, e.g. 'ki', 'sw', 'zh-Hant'
  validFrom?, validTo?: FuzzyDate
}
NamePart = { type: 'given' | 'family' | 'clan' | 'patronymic' | 'matronymic' | 'baptismal'
                  | 'nickname' | 'maiden' | 'honorific' | 'particle' | 'generation' | 'other',
             value: string }
```
- Display order is a tree setting with a per-name override, because family-name-first (Chinese, Korean, Hungarian) and patronymic chains (Ethiopian, Somali, Arabic "bin/binti") differ.
- `maiden` is a part type on the birth name, not a separate field; the married name is a second `PersonName`.

**`FuzzyDate`**
```
FuzzyDate = {
  kind: 'exact' | 'about' | 'before' | 'after' | 'between' | 'estimated' | 'unknown'
  start?: PartialDate          // for 'between', the lower bound
  end?: PartialDate            // for 'between', the upper bound
  calendar: 'gregorian' | 'julian' | 'ethiopian' | 'hijri' | 'hebrew'
  text?: string                // what the user said: "the year of the locusts", "during the Emergency"
}
PartialDate = { y: number, m?: 1..12, d?: 1..31 }
```
- Every `FuzzyDate` maps to a comparable **interval** `[earliest, latest]` in days, used for sorting, validation and matching:
  - exact `1940-03`: `[1940-03-01, 1940-03-31]`
  - about 1940: `[1935-01-01, 1945-12-31]` (±5 years; a tree setting)
  - before 1960: `[1960 − 30 y, 1959-12-31]` (30-year window, flagged open)
  - after 1960: `[1960-01-01, 1960 + 30 y]`
  - between 1938 and 1942: `[1938-01-01, 1942-12-31]`
- `text` keeps oral anchors ("the year Kenyatta was released"). An optional `eventAnchors` table (local events with known years) can turn them into intervals later.

**`LifeStatus`**: `living | deceased | unknown`. Rule: treat `unknown` as living for privacy unless born more than 100 years ago (setting).

**`Sex`**: `female | male | intersex | unknown`. Used by the relationship namer. `gender` is a separate optional free value for self-description.

**`LifeEvent`**: `{eventId, type, date?: FuzzyDate, placeId?, description?, citations}`.

**`MediaRef`**: `{mediaId, role: 'portrait' | 'document' | 'photo' | 'audio', regions?: {personId, box}[]}` (shared kernel with Media).

### 3.3 Commands and events

Commands run on the client and produce CRDT updates. Each succeeds only if hard rules pass.

| Command | Emits |
|---|---|
| `AddPerson`, `EditPerson`, `RemovePerson` (soft delete; links stay with a tombstone) | `PersonAdded`, `PersonEdited`, `PersonRemoved` |
| `AddChild(parentIds[], childDraft, linkType)` (one screen: "Add a child") | `PersonAdded`, `ParentLinkAdded`×n |
| `AddPartner(personId, partnerDraft, unionDraft)` | `PersonAdded`, `UnionAdded` |
| `LinkParent`, `ChangeLinkType`, `UnlinkParent` | `ParentLink*` |
| `StartUnion`, `EndUnion(status, date)` | `Union*` |
| `MergePersonsInTree(keepId, dropId)` (duplicate inside one tree) | `PersonsMerged` (rewrites links, keeps both name sets) |
| `ResolveMergeIssue(issueId, choice)` | depends on choice |

Undo (BRIEF 5) is the CRDT's undo manager, scoped to the local user's own changes.

### 3.4 Merge checks after sync

After each remote update the client runs the merge checks on touched records and writes local `ReviewIssue`s: `{issueId, kind, records[], detectedAt}`. Issues are shown on the person's page and in a "Needs review" list. They are local, not synced, so two devices do not race to create duplicates; any editor who fixes the data clears the issue everywhere because the check stops firing.

## 4. Suggestion → Review → Apply

One path for every change an editor did not make directly (BRIEF 11).

**`Suggestion`** (aggregate, stored in the tree's **inbox**, not in the tree document; see `data-schema.md` §2.5)
```
Suggestion = {
  type: 'suggestion'
  id: SuggestionId
  source: 'relative' | 'match' | 'same-as' | 'import' | 'form' | 'voice'  // 'voice' reserved, unused in MVP
  // 'form': a relative's answer to a keeper's link. Only owners and editors propose it, to the
  // details inbox, and it may only addPerson, addUnion and addParentLink.
  proposedBy: AccountId                                            // must be the account that signed the item
  createdAt
  changes: Change[]                                                // typed commands from §3.3, with draft ids
  evidence?: { name?, text?, mediaIds? }                           // name: what the relative typed
  supersedes?: SuggestionId
}

ReviewRecord = {
  type: 'review'
  suggestionId
  by: AccountId                                                    // must be the signer
  at
  outcome: 'applied' | 'partly-applied' | 'rejected'
  appliedChangeIndexes: number[]
  comment?
}

WithdrawRecord = { type: 'withdraw', suggestionId, by: AccountId, at }   // `by` must be the signer
```
The inbox holds these three kinds of item. A suggestion's status (`pending`, `applied`, `partly-applied`, `rejected`, `withdrawn`, `superseded`) is not stored: `foldInbox` derives it from the items in order, and the first valid review or withdrawal decides. `foldInbox` ignores an item that does not decode, or whose `proposedBy` or `by` is not the account that signed it.

Lifecycle:
1. **Propose**: anyone with at least `viewer` role writes a signed, encrypted Suggestion to the tree inbox. Viewers cannot write to the tree document itself (server enforces).
2. **Review**: an editor sees one card per suggestion, in plain words ("Wanjiru suggests: Kamau was born about 1931, not 1913"). The editor can accept all, accept some changes, edit then accept, or reject.
3. **Apply**: the editor's client runs the accepted changes as ordinary commands (same hard rules), so the resulting document update is signed by the editor. It then writes a `review` record to the inbox.

Invariants: only a review by an `owner` or `editor` counts; only the proposer may withdraw; a Suggestion's `changes` are immutable after creation (edits make a new one that `supersedes` the old).

## 5. Discovery & Matching

### 5.1 PersonalVault (per user, private)

An encrypted document only the user's own devices can read. Holds: private same-person links, rejected match pairs ("not the same person, don't ask again"), saved relationship queries, local display preferences. Synced like a tree with a key derived from the user's master key (see `crypto-design.md` §2).

### 5.2 SameAsProposal (BRIEF 9)

Models the life of one same-person assertion between `refA = (treeA, personP)` and `refB = (treeB, personQ)`. The proposer must be able to read both trees.

```
SameAsProposal = {
  proposalId
  refA, refB: PersonRef
  proposedBy: AccountId
  basis: { score: number, features: MatchFeature[], note? }     // from the matcher, for the reviewer
  disclosure: { toA: PersonSummary, toB: PersonSummary }          // what each side's reviewer sees about the other person
  sides: { A: SideState, B: SideState }
}
SideState = { suggestionId?, status: 'private' | 'pending' | 'approved' | 'rejected', reviewedBy?, at? }
```

States:
```
            confirm (user)                       post to inbox (delayed, see crypto §8)
 [none] ───────────────────▶ private/private ───────────────────────────▶ pending/pending
                                                                         │          │
                                     editor of A approves ───────────────┘          └─── editor of B approves
                                     → SameAsLink written into A                        → SameAsLink written into B
                                     editor of A rejects → A: rejected                  (independent of A)
```

Rules:
- The proposal itself lives in the proposer's PersonalVault. Each side gets a separate `Suggestion` with `source: 'same-as'` in that tree's inbox. The two suggestions share no identifier the server can see (§8 of `crypto-design.md`).
- Each side is approved or rejected independently. A link can be approved in A and still pending or rejected in B.
- Until a side approves, the link is used only by the proposer's own discovery (BRIEF 9).
- `disclosure.toA` is the minimum the reviewer in A needs about Q: by default primary name, birth year interval, and parents' names. The proposer sees and can trim it before sending, because it copies data from tree B into tree A's inbox.
- If the proposer loses access to tree B before posting, the B side is cancelled.

**`SameAsLink`** (entity inside a tree document, after approval)
```
SameAsLink = {
  linkId
  localPersonId: PersonId                 // person in this tree
  remote: SealedRemoteRef                 // { treeId, personId } encrypted under a key derived from the OTHER tree's key
  remoteSummary: PersonSummary            // the disclosure, for members who cannot read the other tree
  approvedBy: AccountId, approvedAt
  proposedBy: AccountId
}
```
`SealedRemoteRef` means members of A who cannot read B see only "linked to someone in another family's tree", not which tree. Members who can read both resolve it and the relationship finder uses it.

### 5.3 MergedGraph (read model)

Built on the device from every tree the user can read:
1. Load all persons as `PersonRef`s.
2. Union-find over same-person links from: approved `SameAsLink`s in readable trees, plus the user's own private links. Exclude pairs the user rejected.
3. Each union-find class becomes one node; its parent links and unions are the union of its members' links, deduplicated by endpoint class. Conflicts (two different biological fathers) are kept and flagged.

### 5.4 MatchCandidate (read model)

`{refA, refB, score, features[], blockKey}`. Never stored on the server. See `search-and-matching.md`.

## 6. Relationship calculation

Input: `MergedGraph`, persons `A` and `B`. Output: every distinct way B is related to A, closest first, each with an English label, the path(s), and the genetic coefficient `r` (0 for non-genetic routes).

### 6.1 Edge classes

| Edge | Counts as descent for naming | Counts for `r` (genetic) |
|---|---|---|
| ParentLink `biological` | yes | yes |
| ParentLink `unknown` | yes, label flagged "unconfirmed" | yes, flagged |
| ParentLink `adopted` | yes, label gets "(by adoption)" | no |
| ParentLink `step`, `foster`, `guardian` | no; produces step/foster/guardian labels | no |
| Union | no; produces in-law, by-marriage, step and co-spouse labels | no |

### 6.2 Blood relationships

Definitions: `dA` = generations from A up to a common ancestor C; `dB` = from B up to C. A pair of upward paths `(pA, pB)` to C is **independent** if the two paths share no person other than C. Independence removes the ancestors above the closest common ancestor (their paths both pass through the closer one) while keeping genuinely separate routes (double cousins, cousin marriages).

```
function ancestorsWithPaths(x, maxGen = 12):
    result = Map<PersonId, Path[]>          // Path = { nodes: [x, …, ancestor], adopted, unconfirmed }
    stack = [ Path(nodes=[x]) ]
    while stack not empty:
        p = stack.pop(); top = last(p.nodes)
        result[top].append(p)
        if length(p.nodes) > maxGen: continue
        for link in parentLinks(top) where link.type in {biological, unknown, adopted}:
            if link.parent in p.nodes: continue            // cycle guard (bad data)
            stack.push(p.extend(link.parent, adopted |= link.type == adopted,
                                              unconfirmed |= link.type == unknown))
    return result

function bloodRelationships(A, B):
    upA = ancestorsWithPaths(A); upB = ancestorsWithPaths(B)
    pairs = []
    for C in keys(upA) ∩ keys(upB):                       // includes A and B themselves
        for pA in upA[C], pB in upB[C]:
            if (pA.nodes − C) ∩ (pB.nodes − C) = ∅:
                pairs.append({C, pA, pB, dA = len(pA)−1, dB = len(pB)−1})

    // Full vs half: two pairs describe ONE full relationship when their paths are
    // identical below the apex and the two apexes are partners (the couple).
    rels = []
    for each pair p not yet used:
        group = [p] + { q unused : q.dA = p.dA, q.dB = p.dB,
                                  q.pA minus apex = p.pA minus apex,
                                  q.pB minus apex = p.pB minus apex,
                                  areUnionPartners(p.C, q.C) }
        mark group used
        rels.append({
            dA, dB, apexes = group.C,
            halfness = (dA = 0 or dB = 0) ? n/a
                     : |group| = 2 ? full
                     : otherParentsKnownAndDifferent(p) ? half : unknown,
            adopted = all paths in group pass an adopted edge,
            unconfirmed = any path passes an unknown edge,
            r = Σ over group pairs without adopted edges of (1/2)^(dA + dB) })
    sort rels by (dA + dB) asc, then r desc
    return rels
```
`otherParentsKnownAndDifferent(p)`: take the two people just below the apex on each path; if each has a known other parent and the two differ, the relation is half. If either other parent is missing, return `unknown` and label without "half-" but with "(may be half)". This stops the app calling siblings half-siblings just because a father was never recorded.

### 6.3 Naming a blood relationship (B relative to A)

| dA | dB | Label (by B's sex: m / f / unknown) |
|---|---|---|
| 0 | 0 | self |
| 1 | 0 | father / mother / parent |
| k≥2 | 0 | (k−2)× "great-" + grandfather / grandmother / grandparent |
| 0 | 1 | son / daughter / child |
| 0 | k≥2 | (k−2)× "great-" + grandson / granddaughter / grandchild |
| 1 | 1 | brother / sister / sibling |
| 2 | 1 | uncle / aunt / parent's sibling |
| k≥3 | 1 | (k−3)× "great-" + "grand-" + uncle/aunt (grand-uncle = great-uncle) |
| 1 | 2 | nephew / niece / sibling's child |
| 1 | k≥3 | (k−3)× "great-" + "grand" + nephew/niece |
| m≥2 | n≥2 | `ordinal(min(m,n) − 1)` cousin, plus `|m − n|` "removed" (once, twice, 3 times) |

Modifiers: `half-` when halfness = half (siblings, aunts/uncles, nieces/nephews, cousins); "(by adoption)"; "(unconfirmed)". If two independent relationships produce the same label with disjoint apex couples, render once as "double first cousin".

### 6.4 Relationships by marriage, step and foster

Run only after blood search returns nothing, or always when the user asks "show all connections".

```
function affinalRelationships(A, B):
    out = []
    for S in partners(B):                         // B is the partner of A's relative S
        for r in bloodRelationships(A, S):
            if (r.dA, r.dB) = (0, 0):           out += spouseLabel(B)              // husband / wife / partner
            elif (r.dA, r.dB) = (1, 0):         out += "step-" + parentLabel(B)    // unless B is also a parent
            elif (r.dA, r.dB) = (1, 1):         out += siblingLabel(B) + "-in-law"
            elif (r.dA, r.dB) = (0, 1):         out += childLabel(B) + "-in-law"
            elif r.dB = 1 and r.dA ≥ 2:         out += name(r with B's sex) + " by marriage"   // aunt by marriage
            else:                               out += name(r, S) + "'s " + spouseLabel(B)    // "second cousin's wife"
    for S in partners(A):                         // B is a relative of A's partner S
        for r in bloodRelationships(S, B):
            (1,0) → parent-in-law; (1,1) → sibling-in-law; (0,1) → step-child (unless also A's child);
            otherwise → spouseLabel(S) + "'s " + name(r)                                // "wife's cousin"
    if no shared parent and some parent of A is a partner of some parent of B: out += "step-" + siblingLabel(B)
    if partners(A) ∩ partners(B) ≠ ∅: out += "co-" + spouseLabel(B)                   // co-wife
    for explicit ParentLink(type in {step, foster, guardian}) between A and B: out += "<type> " + label
    for children of A's foster parent: out += "foster " + siblingLabel(B)
    return out
```
Unions with status `divorced` or `annulled` prefix "former" ("former sister-in-law"). Widowed unions keep the label.

### 6.5 Output and coefficient

```
RelationshipResult = {
  label: string                          // "second cousin once removed"
  kind: 'self' | 'lineal' | 'collateral' | 'affinal' | 'step' | 'foster'
  dA, dB, halfness, adopted, unconfirmed
  apexes: PersonRef[]                    // "through Kamau and Wanjiku"
  paths: PersonRef[][]
  r: number                              // coefficient of relationship
}
```
For a couple checking relation (BRIEF users), show the total `r` across all blood relationships and the closest label, in plain words: "You are second cousins through Kamau. You share about 3% of your DNA by descent." Children of the couple would have an inbreeding coefficient of `r / 2`. Unconfirmed links are listed separately ("If Njeri is really Peter's mother, you are also…").

### 6.6 Verified behaviour

A throwaway prototype of §6.2–6.4 produced these results on a test family (Kamau with two wives, Wanjiku and Njeri; Njeri also had a child with Peter):

| Query | Result |
|---|---|
| Mwangi → Wairimu (same two parents) | sister, r = 0.5 |
| Mwangi → Otieno (same father, different mothers) | half-brother, r = 0.25 |
| Baraka → Chebet (fathers are half-brothers) | half first cousin, r = 0.0625 |
| Zawadi → Neema | first cousin once removed |
| Zawadi → Kamau | great-grandfather |
| Baraka → Juma (aunt's husband) | uncle by marriage |
| Mwangi → Grace (child of Kamau's other wife with another man) | step-sister |
| Wanjiku → Njeri | co-wife |
| Mwangi → Njeri | step-mother |
| Akinyi → Wairimu (husband's sister) | sister-in-law |
| Baraka → Tumaini (adopted by cousin Neema) | first cousin once removed (by adoption), r = 0 |
| Double cousins (two brothers married two sisters) | two independent "first cousin" results, total r = 0.25 → "double first cousin" |

Limits: depth is capped at 12 generations; path enumeration is exponential in pedigree collapse, so cap at 64 paths per ancestor and say "and other, more distant connections".

### 6.7 Localisation

The calculator returns structure (`dA`, `dB`, halfness, sides, sexes of each person on the path); a per-locale `KinshipNamer` renders it. English is one namer. Many African and Asian kinship systems are classificatory (a father's brother is "father"; maternal and paternal uncles have different words), which needs the sex of the intermediate people, so `paths` keeps them.

## 7. Sharing & Access

**`TreeMembership`** (aggregate per tree, mirrored server-side for enforcement)
- Members: `{accountId, role: 'owner' | 'editor' | 'viewer', via: 'direct' | GroupId, addedBy, addedAt}`.
- `KeyEpoch {epoch: n, createdBy, reason: 'created' | 'member-removed' | 'device-lost' | 'scheduled'}`.
- `MembershipLog`: append-only, hash-chained events signed by an owner (`MemberAdded`, `RoleChanged`, `MemberRemoved`, `KeyRotated`, `OwnershipTransferred`).
- Invariants: at least one owner at all times; the app warns until there are two owners (data-loss protection, see `crypto-design.md` §5); only owners change roles or remove members; removing a member rotates the key epoch; an editor cannot remove an owner.

**`Invite`**: `{inviteId, treeId | groupId, role, createdBy, expiresAt, maxUses (default 1), requiresApproval (default true), status}`. Invariant: role ≤ creator's role.

**`Group`**: a church, clan association or friend group. `{groupId, members with role admin | member, epoch}`. A tree shared with a group gives every group member the role chosen at share time (max `editor`).

## 8. Identity & Accounts

**`Account`**: `accountId`, `identityPublicKeys {sign, box}`, `encryptedKeyBundle`, `unlockMethods[]` (password, passkey PRF), `recovery: RecoverySetup`, `profile` (display name, photo; encrypted, shared to trees via membership).
Invariants: at least one unlock method; at least one recovery method before the user can own a tree with other members (the app nags until set).

**`Device`**: `deviceId`, `deviceSignPublicKey`, `certificate` (signed by identity key), `label`, `lastSeenAt`, `revokedAt?`. Invariant: a revoked device's certificate is never accepted again.

**`RecoverySetup`**: `{recoveryKit?: {createdAt, verifiedAt}, trustees?: {threshold, shares: [{trusteeAccountId}]}, passkeys[]}`.

## 9. Media

**`MediaAsset`** (metadata lives in the tree document; bytes in R2): `{mediaId, blobId, blobKey, mime, byteLength, width?, height?, durationMs?, thumbnailBlobId?, thumbnailKey?, takenAt?: FuzzyDate, caption?, regions: {personId, box}[]}`.
Invariants: `blobKey` never leaves the encrypted document; deleting a person does not delete media (another person may be tagged).

## 10. Printing

**`PrintTemplate`** (versioned static asset shipped with the app): `{templateId, version, chart: 'pedigree' | 'descendants' | 'fan' | 'hourglass' | 'family-group-sheet' | 'flipbook', pageSizes[], options schema}`.
**`PrintJob`** (local only): `{rootPersonId, generationsUp, generationsDown, includeLiving: 'full' | 'names-only' | 'hidden', includePhotos, template, pageSize}` → PDF built in the browser (BRIEF 7). Invariant: living people default to `names-only`.

---

## Decisions needed

1. **Unions are strictly pairwise.** Recommendation: yes. A polygamous household is several unions sharing one partner, ranked. Alternative: n-ary unions; rejected because it complicates half-sibling logic and GEDCOM export.
2. **Placeholder persons for unknown parents.** Recommendation: allowed, created only on the keeper's request ("These children have the same father, but we don't know his name").
3. **"About" window for approximate dates.** Recommendation: ±5 years default, editable per tree.
4. **Default living-person rule.** Recommendation: treat unknown status as living unless born more than 100 years ago; prints show living people by name only.
5. **Same-person disclosure default** (what tree A's reviewer sees about tree B's person). Recommendation: primary name, birth-year interval and parents' names, trimmable by the proposer.
6. **Kinship languages at launch.** Recommendation: English namer first, then Swahili and Kikuyu namers designed with native speakers before Stage 4.

## Objections

None to the BRIEF. Note: BRIEF 9 says the link is "written into that tree". This model writes it into the tree document but seals the remote tree reference so members who cannot read the other tree learn only that a link exists.

# MVP scope

## Recommendation

**Appetite: one 6-week cycle for the MVP build, plus a 2-week cool-down for fixes and a pilot with 3–5 real families.** Scope flexes to fit; the date does not.

The smallest MVP that proves the core value: **a keeper builds a tree for a family with multiple marriages, shares it privately by link with relatives who have no account, and those relatives find themselves and see how they are related to anyone in it.** That tests the three riskiest bets at once: that the graph model handles real African family shapes, that E2EE onboarding through an invite link is smooth enough, and that "how are we related?" is the moment people care about.

Cross-tree discovery, groups and print are the differentiators, and they are Stage 4 in the brief. The MVP should make them possible (data model, key design) but not ship them. Voice is deferred beyond that (brief decision 11); the MVP only builds the shared review step that voice will reuse.

## MoSCoW

### Must have (MVP, 6 weeks)

| Item | Why |
|---|---|
| Sign up with passkey, password fallback | Entry point; passkey removes the password problem for elders |
| Printable / PDF recovery kit + "add another device" | Without recovery, E2EE loses families' data; this is the cheapest safe pair |
| One tree per user (can own one, view many) | Keeps navigation simple; multiple owned trees can wait |
| Add/edit person with partial dates, other names, placeholder "Unknown" | Core data entry |
| Multiple partnerships per person; parent links with types; child with one or two parents | The brief's graph requirement; the product fails without it |
| First-tree wizard (flow 2) | Proves the "under 3 minutes" claim |
| Simple list view | Elder requirement; cheaper to build than the graph and fully usable alone |
| Tree view (graph), read-mostly, 3–4 generations around focus | Keepers expect it; the "wow" in demos |
| Person page | Hub for all actions |
| Share by link with See / Edit roles; accept invite with inline sign-up | Core loop |
| Manage access and revoke | Trust requires a visible off switch |
| "How are we related?" within the trees the user can see (no cross-tree matching) | The core value moment; works across shared trees once same-person links exist later |
| Search (fuzzy names) across visible trees | Elders and relatives find people by name |
| Offline editing and sync | PWA promise; families edit in places with poor data |
| Undo and "Recently removed" | Elder requirement and safety net |
| Larger text, Simple mode (read aloud was built, then removed 2026-12-05) | Elder requirement; mostly CSS |

### Should have (next cycle)

| Item | Why it waits |
|---|---|
| "See and suggest changes" role and Review suggestions screen | Built for the keeper, behind `TAWI_ASK_THEIR_SIDE`: a keeper asks a relative for their side and reviews the answers on Review suggestions. Not built: the viewer "suggest changes" role, so a viewer still cannot suggest changes. MVP can use Edit or See. Voice suggestions later use the same review step |
| Same-person review, private link, and two-sided approval (brief decision 9) | Prerequisite for the cross-tree finder; needs the proposal message channel |
| Cross-tree match suggestions (on device) | Differentiator; depends on the item above |
| Print: one wall chart and one flipbook template | Strong for funerals and reunions; rendering is self-contained work |
| Time-limited shares | Needed for the couple case; small once revoke exists |

### Could have (later)

- Groups (church, clan) with per-member tree sharing and background matching across many trees.
- Social (trusted-relative) recovery: built after this cut, see trusted-recovery.md.
- Branch-level sharing (share only my mother's side).
- Swahili and other language UI; local kinship terms in finder results.
- Photos beyond one profile photo per person; story attachments.
- GEDCOM import/export.
- Print-shop export (explicit, user-initiated; brief decision 7).
- Voice entry (brief decision 11). Reuses the Review suggestions screen.

### Won't have (v1)

- Public trees or global search across users (contradicts the brief).
- Server-side matching or rendering (contradicts the brief).
- Native app store apps.
- DNA integration.
- Automatic merging without human confirmation.

## Rabbit holes to avoid in the MVP

- **Graph layout.** Polygamous families with many children break most tree-layout libraries. Fix the layout rule: focus person plus 3–4 generations, partnerships side by side, and let the simple list carry the rest. No free-form dragging.
- **Kinship naming.** Support parent/child, sibling (full/half/step), grandparent, aunt/uncle, cousin with degree and removal, in-law. Skip exotic cases; say "related through X" when unsure.
- **Key rotation on revoke.** Do it simply (rotate the tree key, re-wrap for remaining members) and do not try to support per-branch keys yet.
- **Sync conflicts.** Last-writer-wins per field with an audit trail is enough for one keeper plus a few editors.

## Decisions needed

The brief has settled voice (deferred, decision 11), business model (none, decision 10) and same-person merging (two-sided approval, decision 9). These remain.

### D1. Account recovery
- **Options:** printed recovery kit; passkey PRF (synced through iCloud or Google keychains); second device; social recovery (2-of-3 trusted relatives); a mix.
- **Recommendation:** MVP ships passkey + recovery kit PDF + second device. Social recovery follows in a later cycle and becomes the default suggestion for elders. Never a server-held escrow key, because it would void the privacy promise.

### D2. Who approves a same-person link for a tree
- **Options:** (a) any editor of the tree, first answer wins; (b) only the owner; (c) owner, or any editor if the owner has not answered in 14 days.
- **Recommendation:** (a). Keepers often share editing with a sibling; waiting on one owner stalls the feature. Any editor can later remove a link, so a wrong approval is reversible.

### D3. What the approving editor gets to see
- **Options:** (a) only the proposed person's card (name, years, place, parents' and partners' names); (b) the card plus two generations around the person; (c) nothing beyond what they can already see, so editors without access to the other tree approve blind.
- **Recommendation:** (a). It gives enough to judge and exposes the least of the proposer's tree. The proposer sees the exact card before sending.

### D4. Does a declined link stay private to the proposer?
- **Options:** (a) yes, if the proposer chooses "Keep it for me anyway"; (b) no, a decline deletes it.
- **Recommendation:** (a). The brief already allows private links before approval; a decline should not erase the proposer's own belief, only keep it out of the other tree.

### D5. Re-sharing
- **Question:** Can someone with See access share the tree onward (e.g. Kevin shares his family's tree with Njeri without involving the keeper)?
- **Options:** (a) never; only owners and editors share; (b) allow with the owner notified; (c) owner sets per tree.
- **Recommendation:** (a) for MVP. It is the simplest rule to explain and to enforce. The couple case then needs each to ask their own keeper, or to share the tree they own.

### D6. Living-person privacy inside a shared tree
- **Question:** When a tree is shared, should living people's birth dates, contact details and "private details" be visible to viewers?
- **Recommendation:** viewers see names and relationships of living people, but not exact dates or private details unless the owner turns it on per share. Editors see everything.

### D7. What "Unknown" means for the finder
- **Question:** Do two placeholder "Unknown father" records ever count as the same person? Do sibling links imply a shared unknown parent?
- **Recommendation:** placeholders never match automatically; siblings entered via the same parent share that placeholder, so half/full sibling status stays correct.

## Objections to the brief

- **Decided #3 (cross-tree discovery on device) at group scale.** A 30-tree group could mean 5,000–10,000 people decrypted and matched on a 2 GB phone. It is feasible with a worker, blocking keys by name and decade, and thumbnails only, but MVP should not include groups until a performance spike proves it. Not a contradiction of the decision, just a sequencing flag.
- **Stage 3 lists "fuzzy search" but not the relationship finder; Stage 4 lists the finder.** I recommend moving the within-visible-trees finder into the MVP, because it is the core value moment and cheap once the graph exists. Cross-tree matching stays in Stage 4.

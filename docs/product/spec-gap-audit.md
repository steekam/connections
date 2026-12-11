# Spec gap audit, 2026-12-06

Compares what `main` (`7371eac`) builds against `docs/brief.md`, `mvp-scope.md`, `screens.md`,
`workflows.md`, `use-cases.md`, `docs/delivery/roadmap.md` and `client-feedback-2026-12.md`.
Evidence is code in `apps/` and `packages/` and the Playwright tests in `e2e/tests/`. Work that sits
on an unmerged branch counts as **not built**.

Note, 2026-12-09: the branches named below are gone. Their last state is kept in the local tags
`archive/backup-google-drive`, `archive/canvas-editing` and `archive/canvas-v2`.

Note, 2026-12-10: release core items 1 to 8 (section 3) are built and live. Item 9, the pass on real
phones, is the one left. Item 7 was already enforced by encryption when this audit was written.

Goal of this audit: ship the core product (a keeper builds and edits the family, relatives see it and
find how they are related), and defer everything else until about three months of real use.

## 1. Status of every Must, Should and client-feedback item

### Must have (MVP)

| Item | Status | Evidence |
|---|---|---|
| Sign up with passkey, password fallback | Built | `screens/account/sign-up.tsx`; `account.spec` "sign up and unlock with a passkey" |
| Recovery page (PDF kit) + add another phone | Built | `screens/account/recovery-page.tsx`, `add-phone.tsx`; `server-copy.spec` "a private family comes back from the recovery page", `shared-second-phone.spec` "a second phone linked by QR" |
| One tree per user, view many | Partial | A phone opens one family at a time (`docs/handover.md`, known limits); other families appear only through `screens/cross/families.tsx` |
| Add/edit person: partial dates, other names, "Unknown" placeholder | Built | `forms/person-fields.tsx`, `forms/date-fields.tsx`, `packages/domain/src/person.ts:90`; `family.spec` "a date is changed to 'about 1940'" |
| Multiple partnerships, typed parent links, child with one or two parents | Built | `screens/links.tsx`, `add-relative.tsx`; `family.spec` "a second wife and her children", "saying whose child it is cannot be skipped" |
| First-tree wizard (workflow 2: mother, father, partner, children, grandparents) | Partial | `add-person.tsx` `FirstPerson` asks only for "my name", then drops the keeper on the person page. No guided card sequence |
| Simple list view | Built | `screens/list.tsx`; `family.spec` "the simple list shows the family around one person" |
| Tree view, 3–4 generations around focus | Built | `screens/tree/`; `tree.spec` "every co-wife's household is drawn", "Find puts a person in the middle" |
| Person page as hub | Built | `screens/person.tsx`; `tree.spec` "a tap opens the person" |
| Share by link, See / Edit roles, join with inline sign-up | Built | `screens/sharing/share.tsx` ("Add and change" / "Only look"), `join.tsx`; `sharing.spec` "invite, approve, sync both ways, then remove" |
| Manage access and revoke (key rotation) | Built | `sharing/invites.ts:319` `rotateKey`; same `sharing.spec` test. Limit: only the inviting phone can approve a join (`handover.md`) |
| "How are we related?" within visible trees | Built | `screens/relations/finder.tsx`; `relations.spec` "the finder names a half-brother", "a co-wife" |
| Fuzzy search across visible trees | Built | `packages/search`, `screens/search.tsx`; `relations.spec` "finds Ndũta by typing 'nduta'" |
| Offline editing and sync | Partial | App loads and edits offline (`pwa.spec` "the app opens without internet"). WP-15's two-people-offline-then-reconnect test does not exist |
| Undo and "Recently removed" | Built | `state/undo.ts`, `screens/removed.tsx`; `family.spec` "remove and undo, then remove and bring back later" |
| Larger text, Simple mode | Built | `screens/writing-settings.tsx`; `accessibility.spec` "the writing size is kept", "simple mode keeps two tabs" |

### Should have

| Item | Status | Evidence |
|---|---|---|
| "See and suggest changes" role + Review suggestions screen | Built (keeper review only; viewer "suggest changes" role Missing) | A keeper reviews a relative's answer on `apps/app/src/screens/sharing/review-suggestions.tsx`; the relative's form is `their-side.tsx`, the API is `apps/api/src/handlers/forms.ts`. Behind `TAWI_ASK_THEIR_SIDE`. Roles are still `owner`/`editor`/`viewer` only (`packages/api-contract/src/schemas.ts:60`), so a viewer cannot suggest changes |
| Same-person review, private link, two-sided approval | Built | `screens/cross/approvals.tsx`, `links.tsx`; `cross-family.spec` "propose, approve in the other family, then ask across both" |
| Cross-tree match suggestions on the phone | Built | `screens/cross/matches.tsx`, `compare.tsx`, `cross/heavy.ts` |
| Print: wall chart and flipbook | Missing | `packages/print-templates/src/index.ts` is a `hello` stub; no screen |
| Time-limited shares | Missing | Only invite links expire (`share.tsx:259`); membership has no end date |

### Client feedback, December 2026

| # | Idea | Status | Evidence |
|---|---|---|---|
| 1 | One accepted value per fact, with sources | Missing | `validate.ts` flags conflicts; nothing stores sources or an accepted value |
| 2 | Templates/forms that collect data from relatives | Built (one person's side) | `their-side.tsx` (the relative's form, sealed on their phone), `review-suggestions.tsx` (keeper review), `apps/api/src/handlers/forms.ts` |
| 3 | "Send a form about this person" link | Built | `apps/app/src/screens/sharing/ask-their-side.tsx`, linked from the person page; the link carries only a public key and first name after `#` |
| 4 | View a sub-tree (focus on one branch) | Partial | Tree opens around a focus person and has "Show the whole tree" (`tree-screen.tsx:243`). No descendants-only, ancestors-only or house filter |
| 5 | Paste text, extract people, propose additions | Missing | No route or code |
| 6 | Validation: child older than parent or ancestor | Partial | `packages/domain/src/validate.ts` has `parent-too-young` (10 years), `ancestor-cycle`, `death-before-birth`; shown after saving on `/family/check` (`family.spec` "a 'please check' card appears"). No warning before save, no grandparent or ancestor age check, step links not covered |
| 7 | Canvas: add child and sibling nodes directly on the tree | Partial | `main` has "+" ghost cards that open the full add form (`canvas.tsx` `onAdd`; `tree.spec` "one person is offered places to add relatives"). The in-place add sheets live on unmerged branch `lab/canvas-editing` (`/lab/canvas`, research note verdict: "Keeper: better") |
| 8 | Entity resolution: no duplicates, no wrong merges, no poisoning | Partial | Cross-family links need approval in both trees, with a disputed state and "not the same person" memory (`packages/domain/src/sameAs.ts`). Inside one tree, duplicates are flagged for review only |

## 2. Built but off the core hot path

Hot path: sign up → build the family → edit and fix it → share → relative joins → search and
"how are we related?" → recover a lost phone.

| Feature | Where | Recommendation | What hiding costs |
|---|---|---|---|
| Trusted-relative recovery (2 of 3 up to 3 of 5, helper links, notice poll) | `screens/account/{people,helping,helper-link,recover-people,recovery-notice,ways}.tsx`, `apps/api/src/handlers/trusted.ts`, migration 0008 | **Hide behind a flag.** The brief made it "Could"; the recovery page, password, passkey and second phone already cover recovery. Crypto review 3 asked for an independent review before relying on it | Remove "People I trust" from Ways back in and skip the notice poll at unlock. Routes, migration and tests stay; `trusted-recovery.spec` keeps running with the flag on. Small |
| Cross-family matching (other families, possible matches, compare, approvals, cross-tree finder) | `screens/cross/*`, `apps/app/src/cross/*` | **Hide behind a flag.** Only useful once a person holds two families; a pilot of 3–5 families will rarely do that. Keep the domain rules (they protect against wrong merges) | Hide the Connections rows for Other families, Matches, Approvals, Links. Background matching in `cross/heavy.ts` must not start. `cross-family.spec` runs with the flag on. Small |
| Couple check | `screens/relations/couple.tsx` | **Keep visible.** It is a named user in the brief, it reuses the finder, and it was proven live | None |
| Telemetry ring buffer, breadcrumbs, trace ids | `packages/telemetry`, `support/telemetry*.ts` | **Keep, invisible.** It is how pilot bugs get fixed | None |
| "Recent activity" screen and opt-in with feedback | `screens/activity.tsx`; `telemetry.spec` | **Keep.** Small, and feedback quality depends on it | None |
| Alerting and usage watch (daily digest, threshold emails) | merged `feat/alerting-usage-watch` | **Keep, server only.** Protects the free plan limits | None |
| Backup foundation (backup targets, scheduler, "last saved" line) | unmerged `feat/backup-google-drive` | **Defer; do not merge.** `main` already has download and restore of a locked copy (`screens/account/backup.tsx`) and keeps every family on the server | None; the branch waits |
| Canvas editing lab | unmerged `lab/canvas-editing` | **Merge the add sheets** as part of core item 2 below; drop the `/lab` route | n/a |
| Notes on a person | `screens/note.tsx` | **Keep.** Where a keeper records what someone said; useful bridge for feedback 1 | None |

## 3. Release core: the shortest list that makes a complete product

Ordered by priority. Effort: S = 1–2 days, M = 3–5 days, L = more than a week.

1. **Check ages before saving (feedback 6), S.** Run the domain checks on the draft inside the add and
   edit forms, and warn ("Wanjiru would be 6 when this child was born. Save anyway?") before the save,
   not only on `/family/check`. Extend `validate.ts` to compare a child with every ancestor, not just
   parents, and to cover step and adopted links with a softer warning. Add tests for the client's
   cases: child older than parent, older than grandparent, born after a parent's death.
2. **Edit people on the tree (feedback 7 and node editing), M.** Merge the add sheets from
   `lab/canvas-editing` into the real tree: select a card, then "add child", "add sibling", "add
   partner", "add parent", plus "edit" and "remove" on the selected card, all without leaving the
   chart. Move the four add steps out of `add-relative.tsx` so the forms and the sheets share them, as
   the research note says. Keep the list and person page as the fallback for elders. No free dragging.
3. **Focus on this branch (feedback 4), S–M.** A view filter on any person: descendants only, ancestors
   only, or their house, with one tap back to everyone. View only; no keys or sharing change. Reuse
   `chart/neighbourhood.ts`.
4. **Guided first family (workflow 2), M.** After "Add my name", walk the keeper through mother,
   father, partner, children and grandparents, each with Skip and "I don't know". With item 2 this can
   be a sequence of the same sheets on the tree, so it costs less once item 2 lands.
5. **Duplicate check on add (feedback 8, inside one tree), S.** When a new person's name and years
   match someone already in the family, ask "Is this the same Wanjiru?" before saving. The search
   index already scores this.
6. **Any owner phone can approve a join, M.** Today only the inviting phone can, so a relative waits
   until the keeper opens that phone. Confirm this limit still holds before starting.
7. **Hide living people's dates from viewers (decision D6), S–M.** Viewers see names and links of
   living people; exact dates and private notes need Edit. Nothing in `sharing/` does this today.
8. **Two phones offline, then reconnect (WP-15), S.** One e2e test that both phones converge. It
   proves the offline promise the product makes.
9. **Real-phone pass, S.** QR linking, install, and a full recovery on a real iPhone and Android
   phone. Headless browsers cannot do these (`handover.md`).

Items 1–3 answer the client's main asks. Items 4–9 close the gaps a keeper and relatives hit in the
first week.

## 4. Defer for three months of real use

- **Sources and an accepted value per fact (feedback 1).** Matters when facts come from several
  people; until forms exist, the keeper types everything and notes cover the source. Revisit with 2 and 3.
- **The viewer "suggest changes" role with a review inbox.** Forms for relatives and the keeper's
  Review suggestions screen are built (section 1, feedback 2 and 3). The viewer role reuses that
  review pipeline, L. Until then, trusted relatives get Edit and the rest get "Only look". Build it
  once pilot families show who wants to contribute.
- **Paste text to extract people (feedback 5).** Needs the review pipeline and on-phone parsing; L.
- **Print: wall chart and flipbook.** Strong for funerals and reunions, but self-contained; L. Wait
  until families ask for it.
- **Time-limited shares.** Needed for the couple case, which already works through the couple check.
- **Trusted-relative recovery and cross-family matching:** built, kept behind flags (section 2).
- **Backup targets (Google Drive and others):** leave on the branch.
- **Opening several families on one phone at once,** groups, branch-level sharing, Swahili, more
  photos, GEDCOM, voice. All "Could" or later in `mvp-scope.md`.

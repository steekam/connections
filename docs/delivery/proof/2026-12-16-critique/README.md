# Critique of the current app, 16 December 2026

⚠️ DEGRADED: single-context (delegated read-only run). One reviewer did the design review and the detector pass in the same context, so the two passes were not independent.

**What was looked at.** Branch `design/cohesion` at 58c6851. The pictures in `docs/design/screens/app/` (whole-page, 390 light mostly; plus Simple, dark and 1280 where layout matters), `PRODUCT.md`, `DESIGN.md`, and the code in `apps/app/src/`. States with no picture (joiner's first screen, view-only member, a relative waiting, tree with a person selected) were read from code. No browser or second phone was driven. `impeccable detect --json apps/app/src` returned 3 advisories (two literal `#000` in `screens.css`, the 26px wordmark in `ui/components.css`); none affects a person.

The earlier reviews are `docs/delivery/proof/2026-12-review/ux-audit-2026-12.md` (items 1 to 22) and `impeccable-critique-2026-12.md`. Their status is in section 5.

## 1. Design health score: 29/40, Good

Up from 24/40 in the earlier critique.

| # | Heuristic | Score | Key issue (finding to fix, next point) |
|---|-----------|-------|------|
| 1 | Visibility of system status | 3 | Saved chip, toasts with Undo, waiting-relative notice on Home, guided first-family hints. Joiner's waiting screen is unpictured (F12). |
| 2 | Match system and real world | 3 | Plain words almost everywhere. "only you so far" points the wrong way (F7) and a father's other wife is a "step-mother" (F3 -> 4). |
| 3 | User control and freedom | 3 | Undo on every change, Back, "Get back in" first. Undone adds pollute "Recently removed" (F6). |
| 4 | Consistency and standards | 3 | One type system and token set now. Drift remains: answer not at the Reveal size (F11), initials tile (F13), four date formats (F10). |
| 5 | Error prevention | 3 | Parent form starts on an option the app then refuses (F4); sign-up switch starts on (F9). |
| 6 | Recognition rather than recall | 3 | Tabs carry words. In Simple mode, Search and "How are we related?" have no entry (F1 -> 4). |
| 7 | Flexibility and efficiency | 2 | "Save and add another" and tree plus-points help the keeper. No shortcuts to a person or a relation in Simple mode (F1), nothing for a keeper adding a whole house quickly beyond that. |
| 8 | Aesthetic and minimalist design | 3 | Calm, ruled lists, one display line. The first form after sign-up shows nine fields (F2 -> 4). |
| 9 | Error recovery | 3 | Plain refusals, lock screen offers real ways back. A removed person cannot be found by search (F5). |
| 10 | Help and documentation | 3 | Guides match the screens now; hints in the tree; "What the lines mean". No help inside Simple mode's Home. |
| | **Total** | **29/40** | **Good: address the weak areas, the foundation is solid** |

## 2. Design specificity verdict

Authored for this product. The cotton-and-ink field with one madder accent, houses as equal columns, a night-green answer panel and the Fork mark could not be lifted into a generic genealogy app. The words are specific too ("house", "keeper", "recovery page", "Save and add another"). The remaining generic parts are the plain form screens (Add your name, Share this family), which look like any settings form.

Deterministic scan: 3 advisories as above; no false positives that matter. The detector reads markup and CSS and cannot judge layout, so the layout verdict is from the pictures.

## 3. Overall impression

The app now reads as a calm record for an adult, and the December audit's worst blockers (first family, add buttons colliding, joiner never asked who they are, lock screen trap) are fixed in code. What is left is mostly at the edges of the two users the product serves. The elder in Simple mode cannot search or ask how two people are related, which is the product's main question. The keeper's very first screen asks for nine fields and hides the Simple mode offer behind its own Save button. The biggest single opportunity is the elder's path (F1, F2).

## 4. What is working

- **The relationship answer.** "Omondi is your half-brother." on a night-green field, then the path, then the limits ("not a DNA test… Ask your elders") is the product at its best: sentence first, finding then limits (`related-390-light.png`).
- **Houses as equal columns.** Every house header is the same madder; siblings on the person and list screens are grouped under "Anyango's house", not a flat list of "half-brother" repeats (`list-390-light.png`).
- **Recovery and lock.** The lock screen is bare and has one honest way out; "Get back in" offers the recovery page and the other phone first, and deleting the local copy is offered only when the server has everything (`unlock.tsx`, `sign-in.tsx`).

## 5. Earlier reviews: status of every item

### UX audit, 9 December (items 1 to 22)

| # | Item | Status | Evidence |
|---|------|--------|----------|
| 1 | Empty page after first name | Fixed | Saving opens the tree with your card chosen and the three hints (`chart/guide.ts`, `add-person.tsx`); "Save and add another" on the add form (`add-relative-390-light.png`). The form itself is still long: F2. |
| 2 | Empty family before an account | Fixed | `NEEDS_ACCOUNT` in `app.tsx` sends visitors to `/welcome`; `FirstPerson` redirects when status is `new`. Simple mode is asked on "Add your name" (but hidden: F2). |
| 3 | Add buttons pile up around a man with wives | Fixed in code | One "Child" per person, "Child with …" only in the panel when there are several partners (`screens/tree/panel.tsx`, `points.ts`). No picture of the selected state: F12. |
| 4 | "order not known" on every house | Fixed | Labels read "SECOND HOUSE Anyango" (`tree-man-with-wives-1280-light.png`); birth order explained once in the key (`tree-screen.tsx:739`). |
| 5 | Keeper never told a relative is waiting | Fixed | `WaitingNotice` on Home (`screens/sharing/home-notices.tsx`, `home.tsx`). No picture: F12. |
| 6 | Joiner never asked who they are | Fixed in code | `WhichOne` "Which one is you?" (`screens/sharing/join.tsx`). No picture: F12. |
| 7 | Recovery page changes after "Remind me later" | Fixed | Shown page kept until saved; "This is a new page. Once you press Done, throw away any earlier one." (`recovery-page.tsx`, `data/tree-repo.ts`). |
| 8 | "I cannot get in" offers only delete | Fixed | Goes to `/recover` first; delete is last and only when saved everywhere (`unlock.tsx`, `sign-in.tsx` `DeleteCopy`). |
| 9 | View-only member invited to share | Fixed | Home filters Add and Share when `!mayChange()`; "You can look. <names> can make changes." (`home.tsx`, `ViewOnly`). |
| 10 | Parent button when both parents exist | **Open** | Error only after Save (`data/words.ts`); issue #51. |
| 11 | Removed person not findable | **Open** | `search.tsx` says "No one called …"; issue #52. |
| 12 | Simple mode barely larger; drops Search and the main question | **Partly fixed** | Size is now 20px with Atkinson and 56px targets by design; Search and Connections still missing, the code comment says "inside Me" but Me has no such rows. Issue #49. |
| 13 | Home has no tab | Partly fixed | Home is reached by the wordmark on tab roots and Back from the tree. Not filed: see section 7. |
| 14 | Toasts cover the title and follow you | Partly fixed | Toasts sit at the top on the tree and hide behind menus (DESIGN.md); they are not cleared on navigation. Not filed: see section 7. |
| 15 | Tree gets 40% of the phone with a selection | Fixed in code | `crowded()` gives the whole screen to the form and hides the tools (`tree-screen.tsx:472`). No picture: F12. |
| 16 | "Ways back in" names a passkey the person lacks | Fixed | Rows follow what the account has (`ways.tsx`; `ways-back-in-390-light.png`). |
| 17 | "Done" on the recovery page goes Home; "Make the page" | Fixed | Done goes to Ways back in after a shown page; no "Make the page" string left (`recovery-page.tsx`). |
| 18 | Undone add listed in Recently removed | **Open** | `reverted(..., tombstone())` in `data/tree-session.ts`; issue #53. |
| 19 | Invite message has no sender | **Open** | `share.tsx` still says "Join our family tree on Tawi."; issue #55. |
| 20 | Three date formats | **Partly fixed** | `removed.tsx` and people's dates are consistent; `backup.tsx`, `ways.tsx`, `people.tsx`, `phones.tsx` differ. Issue #56. |
| 21 | Co-wives are "step-mother" | **Open** | Needs the owner: issue #59. |
| 22 | "Who told you this?" on your own name | **Open** | Still shown for `self` (`forms/person-fields.tsx:151`); issue #50. |

### Out-of-date guides and in-app text

All fixed: `03-add-your-family.md` describes "Add your name", the tree hints and Simple mode; `09-save-and-restore-a-backup.md` says "Backup file" and the 24 words; `13-ways-back-in.md` matches the build and the trusted-people guide is gone from `docs/guides/`; "Add a new phone" is the app's wording; the in-app passkey, "Make the page" and "I cannot get in" texts are corrected.

### Impeccable critique, December

| Finding | Status | Evidence |
|---|---|---|
| Diamond band under Home header | Fixed | No band in `home-390-light.png`; DESIGN.md forbids it in the app. |
| Home rows are display-size menu | Fixed | 18px list rows. They still repeat the tabs (section 7). |
| "Lately in the family" mislabelled | Fixed | "Recent people". |
| Cute warning copy | Fixed | "Save your recovery page" / "Save recovery page". |
| "Writing" in every header | Fixed | Now in Menu and Me; the welcome page keeps "Bigger writing" on purpose. |
| "16 people · not shared yet" was good | **Regressed** | Now "only you so far": issue #54. |
| House switcher shouting | Fixed | 48px chips (`tree-person-390-light.png`). |
| Two bottom toolbars; "Me" twice | Partly fixed | One icon row plus the tab bar; "Me" no longer doubled. |
| "Smaller / Bigger" meaning zoom | Fixed | Find, My place, Zoom out, Zoom in. |
| Cut-off generation labels | Fixed | "Your generation", "Children". |
| "no marriage recorded" on the line | Fixed | Text only in the couple panel. |
| Three-line centred cards; grey cards for the dead | Fixed | Left-aligned cards; only the head of a house has a tint, as DESIGN.md says. |
| Slashed zeros | Fixed | Plex digits; Simple mode uses Plex Figures. |
| Initials discs on the person page | **Partly fixed** | Rows have none; the top tile still shows an initial: issue #58. |
| Page repeats birth year; siblings flat | Fixed | Facts once; siblings grouped by house (`list-390-light.png`). |
| Sticky actions take 40% of the screen | Fixed | Buttons are in the page flow on a person page. |
| List subtitle cut off; primary Add button | Fixed | Name, summary and switch together; the add button is secondary (default mode). |
| Editor: legends, "Are they living?", "Has died", pill switch | Fixed | "Sex", "Living or deceased", "Approximate" checkbox, not asked about yourself. |
| Add-relative chooser before every add | Fixed | Chooser only in Simple mode (`relative-choices.tsx`). |
| Me has no "me"; Back on a tab root; Lock below tab bar; ungrouped rows | Fixed | `me-390-light.png`. |
| Connections: empty paper | Partly fixed | Two or three rows, no empty page. A whole tab for two links (section 7). |
| Type: Plex body, Archivo 640 display, Atkinson only in Simple | Fixed | `DESIGN.md`, tokens. |
| Canvas editor spec (plus-points, houses, focus) | Built | Selected state and add panel have no picture: F12. |

## 6. Ranked findings

Size: small is a few hours, medium one to three days, large more.

**F1 · P1 · Simple mode has no way to search or ask "How are we related?" · medium** (#49, sonnet)
- *Screen:* Home in Simple mode (`home-390-simple.png`). *Tries:* an elder wants to find Uncle Owino, or ask how she is related to a visitor. *Happens:* two tabs, Family and Me; no search field, no related row; Me does not hold them either. *Fix:* a search field and a "How are we related?" row on the Simple Home list.

**F2 · P1 · "Add your name" shows nine fields and hides the Simple mode offer · small** (#50, sonnet)
- *Screen:* `first-person-390-light.png`. *Tries:* a new keeper types a first name and taps Save. *Happens:* "Only your first name is needed" above nine fields; the "Will someone older use this phone?" switch sits below all of them behind the pinned Save, so it is never seen; "Who told you this?" asks about yourself. *Fix:* fold the extras, put the switch under the name, hide the source field for yourself.

**F3 · P1 · A father's other wives are "step-mothers" · small once decided** (#59, needs owner)
- *Screen:* lists, person page, answer. *Tries:* a keeper from a polygamous family reads "your step-mother" for her mother's co-wife. *Happens:* a word that many families find wrong. *Fix:* the owner chooses the words with the families; then change the naming tables.

**F4 · P2 · Adding a third parent starts as an error · small** (#51, sonnet)
- *Screen:* tree Parent point, add-parent form. *Tries:* add Otieno's step-mother. *Happens:* form opens on "Born to them"; Save is refused with "already has two birth parents". *Fix:* open on "Step-parent" with a line saying why.

**F5 · P2 · A removed person cannot be found · small** (#52, sonnet)
- *Screen:* Search (`search-390-light.png`). *Tries:* find the person just removed. *Happens:* "No one called …". *Fix:* offer "Bring back" for matches removed in 30 days.

**F6 · P2 · Undone adds fill "Recently removed" · medium** (#53, sonnet)
- *Screen:* Me, Recently removed. *Tries:* add by mistake, Undo. *Happens:* the person is listed as removed, with Bring back. *Fix:* mark an undo differently from a removal.

**F7 · P2 · Home says "only you so far" next to "16 people" · small** (#54, haiku)
- *Screen:* Home (`home-390-light.png`). *Happens:* reads as if only one person is in the family. *Fix:* "only you can open it" / "shared with 2 others".

**F8 · P2 · The invite message has no sender · small** (#55, haiku)
- *Screen:* Share, invite text. *Tries:* a cousin gets the WhatsApp message. *Happens:* "Join our family tree on Tawi" from a number they may not know. *Fix:* name the keeper and the family.

**F9 · P2 · "Send reports" starts on at sign-up · small once decided** (#60, needs owner)
- *Screen:* `sign-up-name-390-light.png`. *Happens:* a switch already on, under the promise that not even the Tawi team can read the family. *Fix:* owner decides on, off or ask later.

**F10 · P2 · Four date formats · small** (#56, haiku)
- *Screens:* Restore, Ways back in, My phones, Recently removed. *Happens:* "12/9/2026" beside "9 December". *Fix:* one helper, "9 December 2026".

**F11 · P2 · The relationship answer is 28px, not the 44px Reveal · small** (#57, haiku)
- *Screens:* `related-390-light.png`, `couple-check-390-light.png`. *Happens:* `.relation-answer` uses `--text-xl`; `--text-3xl` is unused. *Fix:* use the Reveal token.

**F12 · P2 · The set has no picture of the states people meet early · medium** (#63, sonnet)
- *Screens:* tree with a selection and add panel, Connections, joiner's two screens, view-only Home, Home with a waiting relative. *Happens:* the largest December fixes cannot be regression-checked by a redraw. *Fix:* draw them in `mise run screens`. Do this first.

**F13 · P3 · A letter tile stands in for a photo · small** (#58, haiku)
- *Screen:* person page (`person-390-light.png`). DESIGN.md bans initials for people. *Fix:* show only "Add a photo".

**F14 · P3 · The welcome picture draws people as silhouettes · small once decided** (#61, needs owner)
- *Screen:* `welcome-390-light.png`. DESIGN.md says illustrations are never people. *Fix:* redraw, or change the rule.

## 7. Not filed, with reasons

- **Home has no tab (audit 13).** Home is reachable by the wordmark and by Back from the tree; no path strands a person. Revisit if testers get lost.
- **Toasts follow you across screens (audit 14).** Undo must outlive a move to the next screen (the keeper adds, then opens the person); clearing on navigation is a product call, not a defect.
- **Home "Next steps" repeats the tabs; Connections is a tab with two or three rows.** Cosmetic and tied to the "Home or tab" decision above.
- **Tree tool row is icons only (Find, My place, Zoom) in the default profile.** Allowed by DESIGN.md; Simple mode adds the words. Watch in testing.
- **"Ask for their side" button on every person page** has a label that explains nothing until tapped. This is wording; it belongs to messaging, issue #47.
- **The first share asks for a second keeper before anything else.** It follows from "a shared tree needs two owners" and the page explains why.
- **Detector advisories** (`#000` in the QR scanner and overlay styles, 26px wordmark): intentional, no person is affected.

## 8. Persona walk-throughs

- **Wanjiru, the keeper (first family, several wives, share, get back in).** Account, recovery page, then "Add your name" (nine fields, F2), then the tree with hints. Adding wives and children from the father's card works, and "Save and add another" saves taps. Stumbles: step-mother wording (F3), adding a step-parent starts in error (F4). Sharing: invite names no sender (F8). Getting back in is sound.
- **Mama Njeri, the elder in Simple mode (via a keeper).** The list is large and readable, with the chooser before adding. She cannot search or ask a relation question (F1). Her Home shows a long list with 31px section headings and two buttons under it; fine for reading, but no way to jump to a name.
- **Kariuki, a relative joining.** "Which one is you?" is the right first screen; the waiting screen's "safety numbers" are explained by the keeper's call. Neither is pictured (F12).
- **Jordan, first-timer.** Welcome is clear; the first form is long and "Sex" with "Intersex" and "Not recorded" on your own name is more than "Only your first name is needed" promises (F2).
- **Sam, assistive technology.** Axe-tested, tab roots have `aria-current`, targets 48px (56px in Simple). No new failure found from the pictures; the new states in F12 need the same axe pass.
- **Casey, one-handed on a phone.** Save is pinned at the bottom; the tree gives the canvas about 60% of the height. Fine.

## 9. Questions to consider

- Should Simple mode's Home lead with "Find a relative" and "How are we related?" ahead of the list, since those are the two things an elder is asked?
- Is the recovery page as an in-app screen the right length for printing and a phone, or should the words come before the QR code?
- Does a keeper need "Next steps" on Home once the first house is built?

## 10. Run notes

Method: single reviewer, read-only, no browser or devices. Snapshot persistence skipped (delegated run). The detector ran on `apps/app/src` (exit 0, 3 advisories). Questions skipped: delegated run.

## Round 2 (16 December 2026)

Read-only review of `design/cohesion` at 7d6c704, after the round-one fixes (#49 to #58, #63) and the redraw. Method: the redrawn pictures in `docs/design/screens/app/` for the touched screens (first-person, home with simple, view-only and waiting, search, related, couple-check, person, add-relative, tree-person, tree-selected, tree-add-wives, connections, join-who, share), the diffs of each fix, and `DESIGN.md`. Still single reviewer, no browser or device driven. Not pictured, so read from code only: the parent form with two birth parents (#51), Search's "Bring back" (#52), Recently removed (#53), the invite text (#55; `share` shows the form before an invite exists), the Restore and Ways back in dates (#56).

### Per-fix verdicts

| Issue | Verdict | Evidence |
|---|---|---|
| #49 Simple mode: search and "How are we related?" | Holds | `home-390-simple.png`: "Find a relative" field (about 60px) and a "How are we related?" row above the relatives; tabs are Family and Me; Search shows Back; the "inside Me" comments are gone (`grep` finds none). Two limits: Simple mode still has no way to Couple check or Other families (only the finder), and the three Simple pictures of the joiner states are not real Simple mode (see N2). |
| #50 Add your name | Holds | `first-person-390-light/dark/simple.png`: two names, then the Simple mode switch on screen with Save; "More about you" is closed; "Who told you this?" is skipped for `self` (`person-fields.tsx`). At 390x844 the disclosure sits under the pinned Save, so it needs a scroll to find, as intended. |
| #51 Parent form with two birth parents | Holds (code only) | `newParentType` sets "Step-parent" and a line says why; the tree and panel use the same helper (`tree/adding.ts`). No picture of this form. |
| #52 Search finds a removed person | Holds (code only) | `RemovedMatches` in `search.tsx` lists people removed in 30 days with "Bring back" for keepers only. No picture of the empty result. It reuses `.check-card`, which has a shadow (N3). |
| #53 Undone adds out of Recently removed | Holds, with debt | The undone add is tombstoned at `1970-01-01` (`tree-session.ts`), so the 30-day filter skips it. Works, but a made-up date in a sync record is a trap for any later code that reads `removed.at` (purge, "removed on", audit). Issue's own comment says so. |
| #54 Home says who can open the family | Holds | "16 people · only you can open it" (`home-390-light/dark.png`); "4 people · shared with 2 others" for the view-only member, who counts the two others correctly. No leftover "only you so far". |
| #55 Invite names the sender | Partial | The sender is named, but the text reads "<name> invites you to the Wanjiru’s family on Tawi." because the default title is "<name>’s family" (`add-person.tsx:49`) and the code adds "the". Found in `share.tsx:54` (N1). |
| #56 One date format | Holds | `grep toLocaleDateString apps/app/src` finds nothing; `dayLine` in `data/format.ts` is used by Search, Removed and the account screens. |
| #57 Reveal size | Holds | `related-390-light/dark.png`: "Omondi is your half-brother." at 44px on two lines, no clipping; `related-390-simple.png` and `couple-check-390-simple.png` at Biggest wrap with no sideways scroll. The long couple-check verdict ("Related: half-brother and half-sister") takes five lines and breaks after "half-" at Biggest. Readable, so not filed. |
| #58 No initials tile | Holds | `person-390-light/simple.png`: only the "Add a photo" link, 48px or larger; no `photo-initials` or `initials(` left in `apps/app/src`. |
| #63 Missing screens | Holds, one flaw | Seven new screens drawn and they show the named states (selected panel, add panel with "Child with …", Connections, Which one is you?, waiting, view-only, "wants to join"). Flaw: the `-simple` files for `join-*`, `home-waiting` and `home-view-only` show the ordinary Home and four tabs in Simple type, not Simple mode (N2). |

Nothing regressed. Dark mode and 390 layouts of the touched screens hold (`home`, `first-person`, `related` checked in dark).

### New findings

- **N1 · P2 · The invite message says "the Wanjiru’s family" · small** (issue filed). Every keeper who used the default family name sends this to relatives.
- **N2 · P3 · The Simple pictures of the join and Home states are not Simple mode · small, not filed.** `screens.spec.ts` dresses the second-phone pages with the Simple type but not the Simple setting, so a real Simple Home with a waiting relative or a view-only note is still unpictured. No person hits it; it only weakens the regression check. Cheap to fix when the spec is next touched.
- **N3 · P3 · `.check-card` casts `--shadow-2` on a page card · small, not filed.** The Search empty state now puts it on screen beside plain text; DESIGN.md says in-page cards never cast a shadow. Decide with the DESIGN.md edit below.
- **N4 · P3 · Simple mode reaches no Couple check or Other families · not filed.** The finder row covers the elder's main question; the two others are keeper tasks. Revisit if a keeper hands the phone over mid-task.

Not new, still open: the owner decisions #59, #60, #61 and the Connections tab and Home "Next steps" repeating the tabs (section 7).

### Score: 32/40, Very good

Up from 29/40.

| # | Heuristic | Round 1 | Round 2 | Why |
|---|-----------|---|---|---|
| 1 | Visibility of system status | 3 | 3 | Joiner and waiting states are now pictured and read well; no change in behaviour. |
| 2 | Match system and real world | 3 | 3 | "only you can open it" fixes the Home line; "the Wanjiru’s family" (N1) and "step-mother" (#59) remain. |
| 3 | User control and freedom | 3 | 4 | Undone adds no longer appear as removals; removed people can be found and brought back. |
| 4 | Consistency and standards | 3 | 3 | Answer at Reveal size, one date format, no initials tile; the shadowed check card (N3) and the Simple pictures (N2) are small drift. |
| 5 | Error prevention | 3 | 3 | Parent form no longer starts as an error; sign-up report switch still starts on (#60). |
| 6 | Recognition rather than recall | 3 | 3 | Simple Home has the search and the question; Couple check and Other families are still out of reach there (N4). |
| 7 | Flexibility and efficiency | 2 | 3 | A name or a relation is one step from Simple Home; short first form. |
| 8 | Aesthetic and minimalist design | 3 | 3 | "Add your name" is now short; Home "Next steps" still repeats the tabs. |
| 9 | Error recovery | 3 | 4 | A removed person is findable with a way back. |
| 10 | Help and documentation | 3 | 3 | Unchanged. |
| | **Total** | 29 | **32** | |

### DESIGN.md edits needed (not made)

1. **Navigation, Header:** "Home alone wears the night field" is false in Simple mode, where Home is the list with a light header and the person's name (`home-390-simple.png`). Add: "In Simple mode Home is the family list and uses the ordinary light header."
2. **Navigation, Tab bar:** it lists "Family, Search, Connections, Me". Add: "Simple mode keeps Family and Me; Home carries the search field and the 'How are we related?' row."
3. **Components, Lists and rows:** name the Simple-mode Home pattern: search field, one "How are we related?" row, then relatives grouped by house under section headings, with a primary "Add a relative of <name>" and a quiet "See all about <name>" pinned above the tab bar.
4. **Elevation, Float Only Rule:** `.check-card` (white card with `--shadow-2`) is used for "Please check" items and now in Search's empty state. Either add it to the shadow list as a raised card or remove its shadow in code and keep the rule as written.
5. **Typography, Reveal:** "the relationship answer" should read "the relationship answer and the couple-check verdict". Add that at Biggest the verdict may wrap to five lines and that this is accepted.
6. **Components (new):** a Notice panel: Clay ground, madder headline, one action. Used for Save your recovery page, "<name> wants to join" and "Will someone older use this phone?". Colors only mentions "quiet panels".
7. **Inputs (new line):** the Disclosure ("Other names", "More about you", "More about them"): a bordered 48px row with a chevron that opens extra fields.
8. **Do's:** add "Do show a quiet 'Add a photo' link where a photo would go, never a tile or initials" to back the Don't on initials.

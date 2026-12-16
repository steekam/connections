> This describes an earlier build of the app. Open items are tracked in issue #48. The screenshots it cites are not in the repo.

# Impeccable critique and audit, December 2026

⚠️ DEGRADED: single-context (delegated read-only run). One reviewer did the design review and the detector pass in the same context, so the two passes were not independent.

**What was looked at.** The built app from `lab/canvas-editing` (bd43ed5), seeded with the polygamous test family (`e2e/tests/family-data.ts`). Screens were captured at 390×844 and 1280×800: Home, Family tree, List, the person page (Otieno), the editor, the add-relative chooser, Connections, Me and `/lab/canvas`. The captures are in the reviewer's scratch folder, not in the repo. The committed shots in `docs/design/applied/` agree with them. The sources read were PRODUCT.md, `docs/brand/identity.md`, `docs/design/README.md`, `docs/brand/tokens.css`, `docs/research/canvas-editing.md` and the screen and CSS sources. `impeccable detect --json apps/app/src` found nothing. It reads markup and cannot judge layout, so it adds no evidence either way.

---

## 0. The verdict in one paragraph

The owner's instinct is right. The November critique removed the loud parts (saffron blocks, the zig-zag frame, 850-weight headings), but the interface still talks to its user like a kiosk. Every row is a big bold sentence. Every screen is a vertical stack of 56px slabs. Toolbars spell out "Smaller" and "Bigger". The accommodations meant for a 75-year-old with cataracts are the default for a 40-year-old keeper, and the keeper is the user PRODUCT.md says the design should favour. The fonts make it worse. Archivo stretched to 112% width and Atkinson Hyperlegible Next at 700 weight are both wide, round and evenly weighted, and together they read as friendly signage, not as a family record. Elders still need large text and large targets, but those belong in Simple mode, not on every screen.

Nielsen score: **24/40** (H1 3, H2 3, H3 3, H4 2, H5 3, H6 2, H7 1, H8 2, H9 3, H10 2). Flexibility (H7) and Minimalist design (H8) cost the most points: there are no shortcuts, no density options and no direct manipulation, and the chrome competes with the content on every screen.

---

## 1. Screen by screen: what reads as childish or wrong

Quoted text is copied exactly from the running app.

### Home (`/`)
- **A Kanga diamond band runs under the header.** The full-width row of saffron and white diamonds below the green header is the only patterned band left in the app. Under a family name, it looks like a party banner. Use the pindo once on the printed book and the landing page. In the app, keep only the Fork mark.
- **The four big rows are a menu, not content.** "See the family / Houses and generations", "Add someone / A child, a partner, a parent", "How are we related? / Also before a marriage" and "Share with a relative / You choose what they may do" are set as display headings of about 30px, the same size as the family name above them. Home therefore opens on a phone-tree menu of instructions. It shows none of the family: no faces, no houses, no counts per house, no record of recent changes.
- **"Lately in the family" is mislabelled.** It lists "Otieno Ochieng / you", "Ochieng Odhiambo / your father" and "Akoth / your mother", which are people recently opened, not things that happened in the family. The heading promises news and shows a history list.
- **The warning copy is cute.** "Keep a way back in" (in red) and "Make the page" turn a serious warning ("a lost phone can mean a lost record") into a riddle. Write: **"Save your recovery page"** and **"Save recovery page"**.
- **"Writing" is a header button on every screen.** A permanent "Writing" control in the header tells every user the app expects them to struggle to read. Move it into the menu and Me. It is already in the menu as "Writing size".
- **"16 people · not shared yet"** is good. Keep it.

### Family tree (`/family/tree`)
- **The house switcher is shouting.** "First house", "Second house" and "Thir…" are outlined boxes about 56px tall with bold type of about 30px, larger than the people's names. The third box is clipped at 390px. The way the houses are labelled carries more weight than the family.
- **There are two bottom toolbars, and "Me" appears in both.** "Find · Me · Smaller · Bigger" sits directly above "Family · Search · Connections · Me", so one screen has two buttons named "Me" that do different things. Together the two bars take about 130px of an 844px screen.
- **"Smaller" and "Bigger" mean zoom here.** Everywhere else they mean text size ("Bigger writing"). The tree uses the same words for a different control. Use magnifier-minus and magnifier-plus icons labelled "Zoom out" and "Zoom in", and keep "Bigger" for text size only.
- **A generation label is cut short.** The generation labels read "Your parents’" and "Your children’s", each ending in a dangling possessive (`chart/layout.ts:688`). They look like a rendering bug. Write "Parents", "Your generation", "Children" and "Grandchildren".
- **"no marriage recorded" is italic grey text on your own partner's line.** It reads as a judgement, and an absence should not be written on the line at all. Show the tie by line style (see §4) and explain it in the line key.
- **Every card is a three-line centred box of the same size.** "Otieno / You / born 1949" and "Brian / Otieno / born 2000" use about 128px of height for three facts. Centred text in bordered boxes looks like a worksheet. Cards for people who have died are tinted grey ("Akoth about 1928 – 2004"), which is the one place where colour ranks people.
- **Zeros are slashed.** "2ØØ4", "2ØØØ" and "197Ø": Atkinson's slashed zero puts a programmer's glyph into every date. In a record made of years, it is the strongest "this is a technical tool" signal on the screen.

### Person page (`/family/person/:id`)
- **Initials discs in sequence look like faces.** "OO", "OO", "AO", "OO", "OO", "AO", "AO", "OO" appear down the siblings list. Initials in Atkinson's round O look like eyes and add nothing, because the name sits right next to each disc. The November critique asked for them to go, and they are still there. Drop them, or show real photos only.
- **The page repeats itself.** The subtitle says "you · born 1949", then a 88px "OO" disc with "Born 1949 / Clan: Kakello" sits beside it. The birth year appears twice in the first 300px.
- **Thirteen siblings appear in one flat list.** In a polygamous family the house is the most useful grouping, and the list ignores it: "your half-brother · born 1953" repeats eight times. Group the siblings under "Akoth's house", "Anyango's house" and "Awino's house", and let the heading carry the "half" relation.
- **Sticky actions take 40% of the screen.** "Add a relative" (a full-width madder slab), "Change details" and the tab bar take about 330px of 844px. Content scrolls behind them in a band about 500px tall.

### List (`/family/list`)
- **The subtitle is cut off from its name.** "Otieno Ochieng" is followed by the "List / Tree" tabs, then "you · born 1949". The subtitle has lost its name.
- **"Add a relative of Otieno"** is a full-width primary button on a browsing screen. Browsing is the main job of this screen, and the add action shouts over it.
- **The rows are good.** "your half-sister · born 1956" is exactly right. Only the discs and the bold weight need to change.

### Editor (`/family/person/:id/edit`)
- **The form runs to 6.5 screens at 390px** (a 5,541px full page). Each radio option is a 64px bordered slab, and every fieldset is stacked.
- **The legend and the options use different words.** "Woman or man?" offers "Woman or girl" and "Man or boy". Ask **"Sex"** with the options **"Female" · "Male" · "Not recorded"**: adults are asked this on every form they fill in.
- **The app asks the user whether they are alive.** On the user's own record it asks "Are they living?", with "Not known" selected. The form never uses "you" when you edit yourself.
- **"Has died"** is gentle but odd. Use **"Living" · "Deceased" · "Not known"**. "Deceased" is the word on Kenyan forms and in obituaries. Note: "Has died" is the current choice, and changing it is a copy decision for the owner.
- **The about-year control is a large pill switch.** "About that year / Turn on if you are not sure" should be a checkbox reading "Approximate".
- **Keep "Write it the way your family says it." and "Who told you this? / So the family knows where it came from."** These are the best lines in the app.

### Add-relative chooser (`/…/add-relative`)
- **"Who would you like to add?"** is a whole page with five rows, put in front of every add. It suits Simple mode. For a keeper it is one extra tap and a page change each time, and the canvas plus-points (§4) make it unnecessary.
- **"A husband, wife or partner"** is fine. **"Someone already in the family / Link two people"** is the one place the keeper truly needs a separate path. Keep it.

### Me (`/me`)
- **The screen has no "me".** The title is "Me", followed by eight identical bold rows: "Add a new phone", "My phones", "Recovery page", "Save a backup", "Restore from backup", "Writing size and simple mode", "Recently removed", "Privacy". It shows no name, no account, no family you belong to, and no security status (for example "Recovery page not saved").
- **A tab root shows a "Back" button.** Me and Connections both show "Back" at the top even though each is a tab. Tab roots do not go back.
- **"Lock Tawi"** is an outlined slab placed below the tab bar in the page flow. Put it in the menu.
- **Group the rows:** "This phone and others" (phones), "Keeping the record safe" (recovery page, backup, restore, recently removed), and "Reading and privacy".

### Connections (`/connections`)
- **"Choose what you want to know."** introduces two rows and then 1,000px of empty paper. Fold it into Home or into the person page ("How is Otieno related to…"), or add the last results.

---

## 2. Type verdict: **replace the body font and recut the display**

**Why it reads as Comic Sans.** The owner is reacting to three things that add up, not to one font:
1. `--stretch-display: 112%` makes Archivo *wider* than normal. The brand doc chose Archivo for
   "heavy, slightly condensed capitals", but the app sets it expanded, mixed case and soft weight
   (520–600). Wide round lowercase at a mid weight is the rounded-signage look.
2. Atkinson Hyperlegible Next was drawn to be unmistakable, not to be quiet. Its exaggerated
   apertures, round O and slashed 0 shout their purpose, and at 700 weight across every row title
   the whole UI reads as an accessibility poster.
3. Everything is bold. Row titles, buttons, the tab bar, toolbar words and the house switcher all use
   `--weight-strong` (700). When everything is bold, nothing is, and a page of rounded bold reads as
   juvenile.

**What must survive:** names like *Illah* and *Ombo* must stay unambiguous (I l 1, O 0, rn m). No text an elder must read goes below 18px, and Bigger and Biggest must reach 24px and 28px. The fonts must cover Swahili, Kikuyu, Luo, Yoruba and Hausa (including ẹ ọ ṣ ɓ ɗ ƙ ƴ) and be under the OFL.

**Recommended pairing:**
- **Body and UI: IBM Plex Sans** (OFL, variable). The I has serifs, the l has a tail and the 1 has a flag. The figures are tabular and lining with a plain zero. It has engineered, adult proportions. Check the hooked Hausa letters before committing. If Plex lacks them, use **Noto Sans** with `ss` alternates for I and l, or keep Atkinson only in Simple mode.
- **Display: Archivo at 100% width (or 94%), weight 640.** Use it for screen titles and the family name only. Section headings use the body font in semibold, which ends the "everything is a sign" effect.
- **Second option:** keep Atkinson Hyperlegible Next as the body font but set it at 400/500 instead of 700, use 18px, turn off the slashed zero if the font has an alternate (not verified here, because fontTools could not open the woff2), and use Archivo at 100% width. This fixes about 60% of the problem.

**Before and after (default size; Simple mode and "Bigger" go back to today's 20px scale):**

| Role | Now | After |
|---|---|---|
| Family name / screen title | Archivo 112% wdth, wght 520, 31px | Archivo 100% wdth, wght 640, 28px/1.15, tracking −0.01em |
| Section heading ("Parents") | Archivo 112%, wght 600, 25px | Plex Sans 600, 20px/1.3 |
| Row title (a name) | Atkinson 700, 20px | Plex Sans 600, 19px |
| Row secondary ("your father · about 1920 – 1998") | Atkinson 400, 20px muted | Plex Sans 400, 18px muted, `tnum` |
| Body / hint | Atkinson 400, 20px/1.55 | Plex Sans 400, 18px/1.5 |
| Button | Atkinson 700, 20px | Plex Sans 600, 18px |
| Tab bar and toolbar labels | Atkinson 400/700, 20px | Plex Sans 500, 15px under a 24px icon (18px in Simple mode) |
| Tree card name / dates | Atkinson 700 ~20 / 400 ~20 (slashed 0) | 18px/600 / 16px/400 `tnum lnum`, plain 0 (18px in Simple mode) |
| Bigger / Biggest | ×1.2 / ×1.4 of 20 | ×1.11 / ×1.33 of 18 → body 20 / 24, then Biggest 28 stays as a third step |

The 16px dates on chart cards break the current rule that nothing goes below 18px. The chart can zoom, so the owner may accept this, but it needs the owner's sign-off.

---

## 3. Audit: density, hierarchy, colour, spacing, targets, accessibility

| Area | Finding | Change |
|---|---|---|
| Density | A 390px screen shows 3–4 people (person page) or 4 cards (tree). The editor runs to 6.5 screens. | Rows 64px instead of about 92px. Cards 2 lines instead of 3. Group radios as 48px segmented rows. |
| Hierarchy | Menu rows on Home, the house switcher and screen titles are all display type of about 30px. The family's names are smaller than the controls. | One display size per screen (the title). Names are the strongest text in every list. |
| Weight | 700 everywhere. | 600 for names and buttons, 400–500 for everything else. |
| Colour | The madder, night green and clay palette is good, adult and specific; keep it. Problems: the grey fill on cards of the dead ranks people; the saffron underline on the active tab plus the night-green Home band plus the diamond band add up to three accents on one screen. | Neutral card fill for everyone. Saffron appears only in the Fork mark and the selection ring. |
| Spacing | The 4px grid is fine. Section gaps (48px) equal page gaps, so groups do not form. | 32px between sections, 12px inside them. |
| Targets | 56px everywhere, with 12px gaps. Rows, chips and toggles are all slabs. | Default 48px (above WCAG 2.5.8 and Android's 48dp). 56px in Simple mode. |
| Chrome | At 390px the header, two toolbars, the tab bar and the sticky actions take 35–45% of the height. | One bottom bar. Actions sit in the content or in a sheet. |
| Navigation | Tab roots show "Back". "Me" appears twice on the tree. "Writing" sits in the header. | Fix all three. |
| Accessibility | Axe-tested. Line styles carry meaning as well as colour. Reduced motion is supported. Contrast is AAA for text. | Keep all of it, and do not make any of it opt-in. Add `aria-current` to tab roots and give the zoom buttons proper labels. |

**What moves into Simple mode (opt-in).** Simple mode exists today ("Shows your family as a list and hides extra pages"). Make it the elder profile, offered at first run and in "Writing size":
- 20px body (Bigger 24, Biggest 28), 18px+ for everything, Atkinson Hyperlegible Next as the font.
- 56px targets with 12px gaps, and words under every icon.
- The add-relative chooser page and full-width sticky primary buttons.
- The list instead of the canvas, and one task per screen.

**What stays the default for everyone:** AA contrast or better, no meaning carried by colour alone, reduced motion, keyboard and screen-reader structure, undo on every change, and plain words.

---

## 4. Canvas editor spec, ready for a prototyper

Goal: the tree is the editor. Tap a person and four plus-points appear. Adding a relative never leaves the canvas. The lab's findings stand: no free dragging of cards, no drag-to-connect, a computed layout, and every add goes through `change()` with Undo.

### 4.1 Canvas
- Background: `--color-bg` with a 24px dot grid (1px dots, soot at 6%). The grid fades out below 50% zoom.
- Chrome: no in-canvas toolbar rows. One floating cluster in the bottom-right corner, 16px from the edges: Search, Locate me (crosshair icon), Zoom out, Zoom in. Each is a 48px icon button with an aria-label and a tooltip. A text label appears under each icon only in Simple mode.
- The tab bar stays. The header holds the family name, a Tree/List switch and the menu. No "Back" at the tab root.

### 4.2 Node anatomy (at 100% zoom)
```
┌───────────────────────────────┐  176 × 64, radius 6, 1px --color-border, fill --color-surface
│ Otieno Ochieng          [You] │  name: 18/600, left-aligned, 1 line, ellipsis
│ 1949 –                        │  dates: 16/400 tnum, muted; "about 1928 – 2004"
└───────────────────────────────┘  padding 12/14. No avatar disc. Photo (if any): 40px square at left
```
- Deceased: same fill as the living. The closed date range carries the fact, and the screen-reader label says "died 2004".
- "You" chip: 14/600, madder text on `--pd-pale`, radius 4.
- Hover (pointer devices): border becomes `--color-border-strong`.
- Selected: 2px madder border plus a 4px ochre ring at 40% opacity offset by 2px. Neighbour nodes that are not directly related drop to 55% opacity.

### 4.3 Plus-points on selection
- Four plus-points sit outside the node, 16px from its edges: **Parent** (top centre), **Child** (bottom centre), **Partner** (right middle) and **Sibling** (left middle).
- Each is a 32px madder circle holding a white 16px "+", with a 48px hit area (56px in Simple mode) and a 16/600 text label placed outward from the node ("Parent" above the circle, "Child" below, "Partner" and "Sibling" beside). Never icon-only.
- **Collisions:** plus-points draw above every other node. Any node under a plus-point or its label fades to 20% while the selection lasts. Plus-points never move to dodge, so they are always in the same place relative to the selected node.
- **Child in a polygamous union:** the selected man shows no Child point. Each of his unions shows its own "+ Child" on the union knot (see 4.4), with the label "Child with Akoth". This answers "whose child?" by where the user taps, so no extra question is needed. A person with one union keeps the normal Child point, which adds to that union.
- **Partner on a man who already has wives:** "+ Partner" adds a new union to the right of the last one. The question "Is this a new wife or a remarriage?" is asked in the form.
- **Keyboard:** Enter selects. Arrow keys move along edges. `P`, `C`, `S` and `R` (partner) open the matching add form. Esc deselects. A shortcut card is listed in Help and shown with `?`.

### 4.4 Edges
| Tie | Drawing |
|---|---|
| Parent → child (biological) | 1.5px soot, orthogonal elbow from the union knot down to the child's top centre, 6px corner radius |
| Adopted / step / fostered | 1.5px, dashed 6/4, `--line-adopted` |
| Parentage unknown | 1.5px, dotted 1/4, `--line-unknown` |
| Union, married | 2px madder horizontal line between the partners, with a **union knot**: a 10×12 diamond (the Fork's diamond), madder fill |
| Union, not formally married or not recorded | The same line dashed 6/4, with a hollow diamond knot. No words on the line; the line key explains it |
| Union ended (divorce, separation) | Dashed line, hollow knot, end year shown on hover or select |

**Polygamous households:** the husband sits on his generation row. A **household rail** (2px madder) runs right from him. Each wife sits on the same row, at an equal 48px gap, ordered by union year. Each has her own diamond knot on the rail just before her card. Order shows only as text in the house label. Every wife's card, knot and spacing are identical. Children drop from their mother's knot, never from the husband.

### 4.5 Houses as clusters
- Each union plus its descendants forms a **house hull**: a rounded rectangle (radius 12) filled `--color-surface-sunk` at 45%, with no border, drawn behind the nodes.
- The label sits at the top-left inside the hull: "Akoth's house · 1st" in 15/600 plus "7 people" in 15/400 muted. Every hull uses the same colour.
- Tapping the label selects the house: the hull outline appears, and the inspector shows the house's members and "Add a child to this house".

### 4.6 Zoom levels that filter detail
| Zoom | What shows |
|---|---|
| ≥ 80% | Full nodes (name, dates, chips). Plus-points available |
| 45–80% | Nodes collapse to 1 line (given name), 120 × 36. Edges simplify. No plus-points; tapping zooms to 100% on that node |
| < 45% | Each house becomes one tile, "Akoth's house · 7", with the generation rows kept. In-laws and people with no link to the focus person hide. Tapping a tile zooms into it |

Transitions: 220ms, `--ease-out`, crossfade. Under reduced motion, the change is instant.

### 4.7 Focus on a subtree
- The inspector has a **Focus** action, and double-tap also focuses. Focus shows the person's ancestors and descendants (by default 2 generations up and 3 down) plus partners. Everyone else collapses into stubs ("+ 9 in Anyango's house") on the edge where they attach.
- A chip pinned at the top centre reads "Showing Otieno's line · Show everyone".
- Focus scope is part of the URL (`/family/tree/:id?focus=1`), so Back restores the previous scope.

### 4.8 Inspector and adding
- **Phone:** a bottom sheet at 40% height holds the name (20/600), the relation to me, the dates and three actions: "Open page", "Edit" and "Focus". The sheet never hides the selected node: the canvas pans so the node sits in the top 60%.
- **Desktop:** a right panel, 360px wide, with the same content.
- **Adding:** tap "+ Child with Akoth". A **ghost node** (dashed border, "New child") appears where the person will land, and the add form opens in the sheet or panel with First name, Family name, Year born, Living, and the buttons "Save" and "Save and add another".
- The form shares its steps with `add-relative.tsx`. On Save, the ghost fills in (220ms), becomes the selected node, and a toast offers "Added Zawadi · Undo".

### 4.9 Accessibility
- The canvas is `role="application"` with a list alternative one tap away, and the list is the default in Simple mode.
- Each node is a button labelled "Otieno Ochieng, you, born 1949, 3 children, 2 partners". Each plus-point is a button labelled "Add a child of Otieno and Akoth".
- Focus order follows the tree: generation, then house, then birth order.
- Every line style is listed in the line key ("What the lines mean"), reachable from the menu.

---

## 5. Prioritised fix list

| # | Priority | Fix | Where |
|---|---|---|---|
| 1 | P1 | Change `--stretch-display` from 112% to 100%. Headings at wght 640 for the title only; section headings use the body font at 600 | `docs/brand/tokens.css`, `ui/base.css`, `screens.css` |
| 2 | P1 | Drop `--weight-strong` from 700 to 600 for names and buttons, and to 400–500 for everything else | `components.css`, `shell.css` |
| 3 | P1 | Remove the initials discs from every list and from the person page | `ui/avatar.tsx`, `person-row.tsx` |
| 4 | P1 | Tree: merge the two bottom bars into one icon cluster; rename zoom to "Zoom in" and "Zoom out"; remove the duplicate "Me" | `tree/tree-screen.tsx`, `shell/tab-bar.tsx` |
| 5 | P1 | Fix the generation labels ("Your children’s" → "Children") and remove the words "no marriage recorded" from lines | `chart/layout.ts:537,688` |
| 6 | P1 | Default body 18px and targets 48px. Move 20px/56px/Atkinson/chooser pages into Simple mode, offered at first run | `tokens.css`, `writing-settings.tsx`, `first-run.tsx` |
| 7 | P2 | Body font to IBM Plex Sans (after checking Hausa glyph coverage); tabular figures and plain zero for every date | `tokens.css`, font assets |
| 8 | P2 | Home: remove the diamond band and the "Writing" header button; replace the four menu rows with the houses and recent changes; "Save your recovery page" | `home.tsx`, `shell/screen.tsx` |
| 9 | P2 | Person page: group siblings by house; remove the duplicate birth year; move "Add a relative" out of the sticky slab | `person.tsx` |
| 10 | P2 | Editor: "Sex: Female / Male / Not recorded"; "Living / Deceased / Not known"; "you" wording on your own record; "Approximate" checkbox; segmented 48px radios | `forms/person-fields.tsx` |
| 11 | P2 | Me: name and account summary at the top; three groups; no "Back" on tab roots; "Lock Tawi" into the menu | `me.tsx`, `shell/screen.tsx` |
| 12 | P2 | Neutral card fill for people who have died | `tree/tree.css` |
| 13 | P3 | Build the canvas from §4: plus-points first (4.3), then union knots and household rails (4.4), hulls (4.5), zoom levels (4.6), focus (4.7) | `lab/canvas-lab.tsx` → `screens/tree/` |
| 14 | P3 | Connections: fold into Home or the person page, or fill the empty screen with recent results | `connections.tsx` |

Questions skipped: delegated run. Snapshot not persisted: this was a read-only delegated run, and the brief allowed one output file.

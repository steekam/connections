# Tawi design critique

⚠️ DEGRADED: single-context (the brief forbids subagents). One reviewer did both the design read and the detector run.

Evidence: screenshots in `docs/delivery/screens/` (wp10 home, wp12 welcome, wp13 tree, wp16 finder and couple check), `docs/brand/illustrations/light.png`, and the live landing page at 390 and 1280 (the browser asked for dark mode).

## Verdict

The product is serious and the interface is cheerful. The bones are good: plain words, one task per screen, a labelled relationship path, honest limits. The skin reads like a school app or a games menu, because almost everything is loud at the same volume. The landing page has the opposite fault: it is so thin that an unrelated app could use it unchanged.

## Health score

| # | Heuristic | Score | Key issue |
|---|-----------|------:|-----------|
| 1 | System status | 3 | "Saved" is visible, but it sits among the navigation icons and looks like a button |
| 2 | Real-world match | 3 | Plain words work; some lines turn childish ("Easy enough for grandparents") |
| 3 | User control | 3 | Back and undo are present |
| 4 | Consistency | 2 | Four button styles and two navigation systems on one screen |
| 5 | Error prevention | 3 | Dates and links tolerate uncertainty |
| 6 | Recognition | 3 | Icons carry labels |
| 7 | Efficiency | 2 | Large headers and tiles push content off the screen |
| 8 | Minimal design | 1 | Border, header block, tiles, alert, sticky button and tab bar all compete |
| 9 | Error recovery | 3 | Judged from copy only |
| 10 | Help | 2 | Little help beside the hard concepts (half-sibling, share percentage) |
| **Total** | | **25/40** | **Acceptable** |

## What reads as childish

- **The zig-zag border on every screen.** It frames the header of each app page and the whole welcome screen. A kanga has one pindo around one cloth; here it is wallpaper, and it looks like party bunting.
- **Saffron as a block colour.** Wife headers, the "You" card, the active tab, avatars, buttons and icon tiles are all `#F4B400`. When everything is highlighted, nothing is.
- **Ultra-heavy condensed display (Archivo 850)** on every heading. "How much family you share" shouts as loudly as the answer.
- **Thick outlines.** 2 to 4px indigo rings on cards, avatars, nodes and buttons give a colouring-book edge.
- **Icon tiles.** Home's three actions are coloured rounded squares in yellow, green and navy: a launcher for a children's tablet.
- **Pill and segmented toggles** in saturated fill (List / Tree, the active tab).
- **Toy isometric illustrations.** Chunky objects with candy bevels (radio, safe, jigsaw halves with a rosette). The welcome tree puts five identical grey silhouettes on a stand. Placeholder people are the worst subject for a product about particular people.
- **Initials circles** such as "OO" three times in one path. They add colour and no identity.
- **Percent as a headline** ("25%") on a couple check, which reads like a quiz score on a question that may end an engagement.

## What to keep

- Atkinson Hyperlegible Next, 20px base, the Bigger and Biggest settings.
- 56px targets and 12px gaps; labelled icons.
- One task per screen and undo everywhere.
- Indigo ink on near-white: strong in daylight.
- The Fork mark.
- The kanga story: pindo (border), mji (centre), jina (saying). The structure is the heritage; the zig-zag is only one expression of it.
- The relationship path with a sentence on each link, and the honest footer about how far back the records go.
- Wives side by side as equals.
- The couple check's neutral wording and its "not a DNA test" note.

## Priority issues

- **[P1] The landing page is too thin to earn trust.** A headline, one sentence, three identical cards, a pilot box. It shows no product, no example answer, nothing on polygamous households, recovery, or what "not even us" costs the user. Someone deciding whether to put their family's private history here has nothing to judge.
- **[P1] The logo disappears on the dark landing page.** The mark's indigo strokes sit on indigo; only the diamond shows.
- **[P1] The tree view spends half the desktop screen on chrome.** Header band, legend bar and four large buttons leave about 490px of 800 for the family, so the children of all three households are cut off.
- **[P2] Every element competes** (see above). Saffron and heavy type are used up before the answer arrives.
- **[P2] Sensitive results look like game results.** The reveal has a toy trophy above it, and the percentage is set large.

## Personas

- **Keeper, 45.** Opens the landing page from a WhatsApp link and cannot show a sceptical uncle what Tawi does or why it is safe.
- **Elder, 72.** Can read everything, but Home asks them to choose among three tiles, a search box, a red warning, a sticky button, three header icons and four tabs: twelve targets. The big, bright treatment says "this was simplified for you".
- **Couple before marriage.** The answer, a clan warning and a percentage arrive at equal weight. The screen should state the finding first, then what it does not prove.

## Detector

`impeccable detect` found two thick one-sided accent borders: `apps/site/src/styles/site.css:142` (the pilot box) and `apps/app/src/screens/screens.css:572`.

## Top 10 changes, in order

1. Retire the zig-zag frame from app chrome. Keep one restrained pindo where a cloth or document edge makes sense: the cover, the relationship result, the printed book.
2. Cut saffron to a single small role (the shared ancestor, or the mark's diamond). Let ink and neutrals carry the screens.
3. Replace the 850 condensed display with a calmer voice (600 weight or a reading serif) and keep one large line per screen.
4. Rebuild the landing page: a real example answer, real households, the privacy trade-off including recovery, the printed book, who it is for.
5. Replace the isometric set with the product's own diagrams, line drawings and the family's photographs. No placeholder silhouettes.
6. Draw the tree and the relationship path as a document: hairline rules, type hierarchy, line styles; no heavy boxes. Give each co-wife's house an equal, named column.
7. Turn Home into a short list: whose record this is, search, three plain rows, one quiet recovery notice. Drop the tiles and the second primary button.
8. Slim the app header to one row on a light ground, and shrink tree controls so the family gets the screen.
9. Present results soberly: the sentence, the shared relative, the two lines of descent, then limits. Percentages sit in body text.
10. Rewrite the childlike lines: "Easy enough for grandparents" becomes "Large type. One question at a time." Name the dead respectfully and say "no marriage recorded", never "illegitimate".

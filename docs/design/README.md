# Design record

How the interface got its look. Two rounds: the Kanga identity, then the Pindo revision after a
critique of the built screens. `tokens.css` in `docs/brand/` is the authority for colour and type;
the screenshots in `applied/` show the shipped screens (the tree, in `applied/tree-v2/`, after its 2026-12 redesign).

1. **Brand direction chosen, 2026-11-28.** Kanga: a framed field, one centre, one line of words.
   Three directions were drawn and the user picked Kanga — see `docs/brand/identity.md` for the
   reasoning and the mark.
2. **The first build was too loud.** Independent critique of the running app and the landing page
   scored the interface 25/40 and named the problem: everything shouted at the same volume. That
   critique, three mockup directions and the recommendation are summarised below; the mockups
   themselves were retired after the choice.
3. **Pindo shipped.** The muted kanga-derived direction replaced saffron blocks and the zig-zag
   frame. `tokens.css` records the palette and roles; `applied/` holds the 390px and 1280px screens.

## What the critique found (2026-11-29)

Verdict: the bones were good — plain words, one task per screen, a labelled relationship path,
honest limits — and the skin looked like a school app or a games menu, while the landing page was
too thin to earn trust. Health score 25/40, with minimal design at 1/5 and consistency at 2/5.

**What made it read as childish:** the zig-zag border on every screen; saffron as a block colour on
headers, "You" cards, the active tab, avatars and buttons, so nothing stood out; ultra-heavy
condensed headings at the same volume as the answer; 2–4px outlines around every card and node;
coloured icon tiles; saturated pill toggles; toy isometric illustrations, including five identical
grey silhouettes on the welcome screen; initials circles; a percentage set as a headline on the
couple check.

**What to keep:** Atkinson Hyperlegible Next at 20px base with Bigger and Biggest settings; 56px
targets; one task per screen and undo everywhere; indigo ink on near-white; the Fork mark; the
kanga structure of pindo, mji and jina; the relationship path with a sentence on each link; co-wives
side by side as equals; the couple check's neutral wording and its "not a DNA test" note.

**Priority problems:** the landing page showed no product and no example answer; the mark
disappeared on the dark landing page; the tree view spent half the desktop screen on chrome; every
element competed with every other; sensitive results looked like game results.

**The ten changes it asked for:** retire the zig-zag frame from app chrome; cut saffron to one
small role; calm the display type; rebuild the landing page around a real answer and real
households; stop using placeholder silhouettes for people; draw the tree as a document rather than
heavy boxes; turn Home into a short list; slim the header and tree controls; present results
soberly, with percentages in body text; rewrite the childlike lines.

## The three directions and the choice

| Direction | Idea | Verdict |
| --- | --- | --- |
| 1 | Ruled records: hairline rules, paper, serif | Most dignified, but risks the "records office" feel identity.md set out to avoid |
| 2 | Calm and plain: soft surfaces, quiet type | Easiest to use, but almost any product could wear it |
| 3 | **Pindo**: muted madder and night green, the kanga frame used once per screen | Chosen: adult, still unmistakably Tawi, and the cheapest to apply |

**Recommendation taken: Direction 3, with Direction 1's ruled layouts for the tree and the
relationship result.** One change was made before building: every co-wife's house header uses the
same colour, so colour never ranks the wives (`--color-house` in `tokens.css`).

## What shipped, and what did not

The palette, frames, type hierarchy, Home layout, tree chrome and result screens follow Pindo.
Headings use one calm weight instead of 850 condensed. The relationship result leads with the
sentence and keeps the percentage in body text.

Not everything in the critique was followed. The isometric illustration set stayed and was
recoloured to the Pindo palette (`docs/brand/illustrations.md`), rather than replaced with line
drawings. Where a screen still differs from the ten changes above, the code is the record.

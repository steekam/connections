# Visual identity

**Chosen: Direction A, "Kanga".** The user picked it on 2026-11-28, with the name Tawi. It is the one visual world that families across East Africa know by heart, it is a family object that carries words, and its framed layout turns directly into app screens and printed flipbook pages. Tokens for it are in `packages/tokens/tokens.css`; the brand board is `brand-board.html`.

**Part-superseded on 2026-11-29.** The structure, the Fork mark, the type pairing and the rules below
are current. The palette in this file (saffron and indigo) was replaced by the muted Pindo palette
after the design critique; `packages/tokens/tokens.css` and `docs/design/README.md` are the authority for colour.

## Scene that sets light or dark

An elder sits outside or by a bright window in Nyeri, Kisumu or Mombasa, holding a mid-range Android phone at arm's length in strong daylight, while a grandchild leans in. Glare and weak eyesight decide the default: **light mode first**, with high-contrast ink on near-white. Dark mode exists for keepers editing at night and follows the same contrast rules.

## Rules every direction must meet

- Body text at 18px by default, with a "Bigger" setting at 24px and "Biggest" at 28px. Nothing a person must read goes below 18px, except the dates on chart cards (16px; the chart zooms).
- Tap targets at least 48 × 48px, with 8px between them.
- **Simple mode** (opt-in, for elders; offered at first run and in "Writing size") keeps the earlier elder profile: Atkinson Hyperlegible Next, 20px body (24px and 28px for Bigger and Biggest), 56 × 56px targets with 12px between them, words under every icon, one task per screen. Contrast, reduced motion and screen-reader structure are not part of it; they apply to everyone.
- WCAG AA at minimum: 4.5:1 for body text and 3:1 for large text and icons. Primary text pairs in the Kanga palette reach 8:1 or more (AAA).
- Colour never carries meaning alone. Every relationship type has a label, and line styles differ (solid for biological, dashed for adopted or step, dotted for unknown).
- Print must survive a black-and-white photocopy, because many families will copy the book at a local shop.

---

## Direction A: Kanga (chosen)

**Concept.** A kanga is the printed cotton cloth East African women wear, gift and pass down. Every kanga has three parts: a bold border (*pindo*), a central motif (*mji*), and a printed saying (*jina*) that speaks for the giver. Relatives give kangas at births, weddings and funerals, so the cloth already marks family moments. The identity borrows that structure: each screen and each printed page is a framed field with one clear centre and one line of words.

**Mood.** Proud, bright and confident, like a family occasion, not a records office. Saturated colour in large fields, with calm white space inside the frame.

**Logo idea.** The mark is a square frame (the *pindo*) holding a branch that forks once. One stem rises and splits into two branches, and a saffron diamond sits at the fork. The two branches are two families; the diamond is the relative they share, so the mark draws the product's main moment, "this is how you are related". The wordmark is lowercase **tawi** in heavy semi-condensed type. The mark works at 16px as a favicon and on cloth for reunion T-shirts and real kangas. See "Mark options for Tawi" below for the alternatives.

**Type pairing** (revised 2026-12, after the impeccable critique in `docs/design/impeccable-critique-2026-12.md`).
- *Display:* **Archivo** at normal width (100%) and weight 640, for screen titles and the family name only. The first build stretched it to 112% and set it in mixed case at a mid weight, which read as rounded signage. Section headings use the body face at weight 600, so only one line per screen is "display".
- *UI and body:* **IBM Plex Sans** (variable, SIL OFL, self-hosted through `@fontsource-variable/ibm-plex-sans`), weights 400, 500 and 600. It keeps similar letters apart (the I has serifs, the l has a tail, the 1 a flag; plain zero), which matters for names like *Illah* or *Ombo*, and it has adult, engineered proportions. Everything is no longer bold: names and buttons are 600, tabs and toolbar words 500, the rest 400.
- *Coverage:* Plex covers Swahili, Kikuyu (Ũ ũ Ĩ ĩ), Luo and Yoruba (ẹ ọ), but not the Hausa hooked letters ɓ ɗ ƙ ƴ or Yoruba ṣ. A 4 kB subset of Noto Sans (SIL OFL) holding only those letters is the fallback, named "Tawi Hooked Letters" in `base.css`; the browser downloads it only when such a letter appears. The critique's alternative, Noto Sans with stylistic alternates for I and l, is not available in the Fontsource build (its feature tables are stripped), and Noto Sans without them loses the I/l distinction.
- *Simple mode:* **Atkinson Hyperlegible Next**, the Braille Institute's low-vision face, with Plex's digits (Atkinson's zero is slashed, which makes a date read 2Ø04) and Plex as the fallback for letters Atkinson lacks (it has no Ũ ũ Ĩ ĩ).

**Palette.**

| Role | Light | Dark | Use |
|---|---|---|---|
| Ink (indigo) | `#1C1E4A` | `#F3F1E8` | Text, frames, primary buttons |
| Paper | `#FBFAF5` | `#11132B` | Page ground |
| Saffron | `#F4B400` | `#F6C33A` | Big fields: borders, headers, the reveal screen. Always with ink text (8.5:1) |
| Leaf | `#1E7A4C` | `#4FC48C` | Confirmations, "same person" links, saved states |
| Kanga red | `#C4122F` | `#FF7A86` | Warnings and recovery kit only |
| Mist | `#E6E8F5` | `#1C1F40` | Cards and input fields |
| Muted ink | `#3D3F66` | `#A9ABC8` | Secondary text (9.6:1 light, 8.1:1 dark) |

Colour strategy: **Committed**. Saffron and indigo own whole regions (the frame, the header band, the reveal), and red appears only when something could be lost.

**Illustration and photo style.**
- Real family photos are the main imagery: phone snapshots, studio portraits and scanned old prints, shown in a thick saffron or indigo frame so mixed quality looks deliberate.
- Pattern comes from flat, geometric kanga-border repeats drawn as exact vectors (diamonds, dots, chevrons). We use no drawn people and no stock "African family on a sofa" photos.
- Relationship lines are thick (4px), rounded, and drawn in ink, with labels on the line.

**Printed flipbook.**
- A5 landscape pages. Every page has the *pindo* border (a 10mm band) with the family name printed in the border, the way a kanga prints its saying.
- Each spread shows one family unit: the parents on the left page, with each partnership in its own column so several wives sit side by side as equals, and their children on the right page.
- A saying runs along the bottom band. Families can pick one, or write their own.
- In greyscale, saffron prints as a light grey and indigo as near-black, so the frame still reads on a photocopy. Photos sit in white mats with a 3mm margin, so cheap printing does not crop faces.
- The cover can be printed as a real kanga panel for reunions.

**Honest risk.** Kanga is East African. West African and Southern African families may see it as a Kenyan or Tanzanian brand. The fix is in the system: the frame-motif-saying structure stays, and the border patterns can come from other cloths (*adire*, *shweshwe*, *kente* strips) as print themes families choose.

## Mark options for Tawi

The first mark, two overlapping rings, was drawn for Nasaba ("kinship"). Tawi means "branch", so the mark should say "branch" too. All three options keep the kanga frame.

| Option | Drawing | For | Against |
|---|---|---|---|
| **1. Fork (chosen)** | One stem splits into two branches; a saffron diamond marks the fork. | Says the name: a *tawi* is literally this shape. Draws the relationship finder's answer, two lines that meet at one shared relative. The diamond repeats the kanga border motif. Three strokes and one fill, so it holds at 16px and on a photocopy. | A Y-shape is common in logos, so the frame and diamond have to carry the identity. |
| 2. Overlapping rings (Nasaba) | Two rings cross; a saffron lens fills the overlap. | Already drawn and tested. Says "shared" clearly. | Says nothing about branches. Reads as a generic Venn or "connect" icon, close to the linking icons of many apps. |
| 3. Sprig | A stem with three or four leaves in alternating pairs. | Warm, botanical, says "growing family". | Close to every genealogy app's leaf or tree. Leaves blur into a smudge below 32px. Shows growth, not how two people are related. |

**Why the fork wins.** It is the only option that means both the name and the product's main moment. The hero diagram on the brand board has the same shape upside down: two lines of descent that meet at Kamau. Ancestry and MyHeritage use leaves and whole trees, so a single geometric fork in a kanga frame stands apart.

**Construction.** On a 100-unit grid: frame 90 × 90 with a 10-unit radius and an 8-unit stroke; stem from y84 to the fork at y60; branches to (28, 26) and (72, 26) with round caps; diamond 22 wide and 26 tall, centred on the fork, saffron `#F4B400` with an ink outline. The diamond stays saffron on every ground, including saffron, where its ink outline keeps it visible.

---

## Direction B: Studio portrait

**Concept.** The neighbourhood photo studio, with its painted backdrop, gold frame and the formal family portrait every Kenyan home hangs in the sitting room. The family photo is the hero; the interface is the frame around it.

**Mood.** Formal, proud and nostalgic.

**Logo idea.** A tall arched frame, like a studio portrait mount, with the wordmark set below it like a studio stamp.

**Type pairing.** **Gloock** (high-contrast display, used only for the names on portraits) with **Atkinson Hyperlegible Next** for UI.

**Palette.** Backdrop teal `#1F5F66` (white text 7.3:1), blush `#F2C9C0` (ink text 11.4:1), frame gold `#B8862B` (3.2:1 on white: decorative and large text only), ink `#1B1B1B`, white `#FFFFFF`.

**Illustration and photo style.** Photos only, in mounted frames with soft paper shadows. Missing photos show a monogram on painted-backdrop teal.

**Printed flipbook.** Each page is a mounted portrait with a caption plate, like a photo album. This looks good with many photos and thin without them.

**Honest risk.** Most families have few photos of elders and ancestors, so many screens would show empty frames. It also leans into nostalgia, while the product's main job, finding living relatives, looks forward.

---

## Direction C: Kiondo weave

**Concept.** The sisal *kiondo* basket, where many strands cross and lock into one strong vessel. Relationship lines are the strands. The tree view is drawn as interlaced lines, and every connection visibly "weaves in".

**Mood.** Crafted, earthy and calm.

**Logo idea.** Three strands that cross in a tight diamond weave, forming an abstract "T".

**Type pairing.** **Bricolage Grotesque** for display with **Atkinson Hyperlegible Next** for UI.

**Palette.** Sisal `#E9DCC0` (ink text 12.5:1), aubergine `#4A2154` (white text 12.8:1), dye orange `#D9591B` (ink text only, 4.4:1), dye green `#2C6B3A` (white text 6.4:1), ink `#241A14`.

**Illustration and photo style.** Weave patterns as exact vector geometry, with close-up photos of sisal texture for marketing.

**Printed flipbook.** A woven band down the spine, with lines that continue across spreads to link generations. This is beautiful on good printers and muddy on photocopies.

**Honest risk.** The sisal ground drifts toward the beige "heritage" look every genealogy app already has, and fine woven lines get hard to see at elder text sizes.

---

## Why Kanga wins

| | Kanga | Studio | Kiondo |
|---|---|---|---|
| Families recognise it | Across East Africa and the diaspora | Widely | Mainly Kenya, Tanzania, Uganda |
| Carries words (plain language, sayings) | Built in | No | No |
| Works with no photos | Yes | Poorly | Yes |
| Elder legibility | High contrast, large fields | Good | Fine lines are a problem |
| Survives a photocopy | Yes | Mostly | Poorly |
| Stands apart from Ancestry and MyHeritage | Strongly | Somewhat | Weakly (beige heritage look) |

## Decisions needed

1. ~~Pick the direction~~. Decided: **Kanga**. Studio and Kiondo stay below as a record.
2. **Cultural review:** have two or three kanga-wearing elders and one West African family look at the brand board before launch, and confirm the borrowed structure reads as respect, not costume.
3. **Regional print themes:** approve offering *adire*, *shweshwe* and *kente*-strip border themes for print so the brand does not feel only East African.
4. **Fonts:** both fonts are under the SIL Open Font License. Approve self-hosting them in the PWA so they work offline.

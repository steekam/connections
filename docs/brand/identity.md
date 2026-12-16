# Visual identity

**Concept: Kanga.** The user picked it on 2026-11-28, with the name Tawi. It is the one visual world that families across East Africa know by heart, it is a family object that carries words, and its framed layout turns directly into app screens. Colour and type tokens are in `packages/tokens/tokens.css`, the single source for colour; `docs/design/README.md` lists the design decisions since.

## Scene that sets light or dark

An elder sits outside or by a bright window in Nyeri, Kisumu or Mombasa, holding a mid-range Android phone at arm's length in strong daylight, while a grandchild leans in. Glare and weak eyesight decide the default: **light mode first**, with high-contrast ink on near-white. Dark mode exists for keepers editing at night and follows the same contrast rules.

## Rules every screen must meet

- Body text at 18px by default, with a "Bigger" setting at 24px and "Biggest" at 28px. Nothing a person must read goes below 18px, except the dates on chart cards (16px; the chart zooms).
- Tap targets at least 48 × 48px, with 8px between them.
- **Simple mode** (opt-in, for elders; offered at first run and in "Writing size") keeps the earlier elder profile: Atkinson Hyperlegible Next, 20px body (24px and 28px for Bigger and Biggest), 56 × 56px targets with 12px between them, words under every icon, one task per screen. Contrast, reduced motion and screen-reader structure are not part of it; they apply to everyone.
- WCAG AA at minimum: 4.5:1 for body text and 3:1 for large text and icons.
- Colour never carries meaning alone. Every relationship type has a label, and line styles differ (solid for biological, dashed for adopted or step, dotted for unknown).
- Print must survive a black-and-white photocopy, because many families will copy the book at a local shop.

## The kanga concept

A kanga is the printed cotton cloth East African women wear, gift and pass down. Every kanga has three parts: a bold border (*pindo*), a central motif (*mji*), and a printed saying (*jina*) that speaks for the giver. Relatives give kangas at births, weddings and funerals, so the cloth already marks family moments. The identity borrows that structure: each screen and each printed page is a framed field with one clear centre and one line of words.

## The Fork mark

The Fork is a square frame (the *pindo*) holding a branch that forks once. One stem rises and splits into two branches, and a saffron diamond sits at the fork. The two branches are two families; the diamond is the relative they share, so the mark draws the product's main moment, "this is how you are related". The wordmark is lowercase **tawi** in heavy semi-condensed type. The mark works at 16px as a favicon.

## Type

**Type pairing** (revised 2026-12, after the impeccable critique in `docs/delivery/proof/2026-12-review/impeccable-critique-2026-12.md`).
- *Display:* **Archivo** at normal width (100%) and weight 640, for screen titles and the family name only. The first build stretched it to 112% and set it in mixed case at a mid weight, which read as rounded signage. Section headings use the body face at weight 600, so only one line per screen is "display".
- *UI and body:* **IBM Plex Sans** (variable, SIL OFL, self-hosted through `@fontsource-variable/ibm-plex-sans`), weights 400, 500 and 600. It keeps similar letters apart (the I has serifs, the l has a tail, the 1 a flag; plain zero), which matters for names like *Illah* or *Ombo*, and it has adult, engineered proportions. Everything is no longer bold: names and buttons are 600, tabs and toolbar words 500, the rest 400.
- *Coverage:* Plex covers Swahili, Kikuyu (Ũ ũ Ĩ ĩ), Luo and Yoruba (ẹ ọ), but not the Hausa hooked letters ɓ ɗ ƙ ƴ or Yoruba ṣ. A 4 kB subset of Noto Sans (SIL OFL) holding only those letters is the fallback, named "Tawi Hooked Letters" in `base.css`; the browser downloads it only when such a letter appears. The critique's alternative, Noto Sans with stylistic alternates for I and l, is not available in the Fontsource build (its feature tables are stripped), and Noto Sans without them loses the I/l distinction.
- *Simple mode:* **Atkinson Hyperlegible Next**, the Braille Institute's low-vision face, with Plex's digits (Atkinson's zero is slashed, which makes a date read 2Ø04) and Plex as the fallback for letters Atkinson lacks (it has no Ũ ũ Ĩ ĩ).

**Why the fork.** It means both the name and the product's main moment. The hero diagram on the brand board has the same shape upside down: two lines of descent that meet at Kamau. Ancestry and MyHeritage use leaves and whole trees, so a single geometric fork in a kanga frame stands apart.

**Construction.** On a 100-unit grid: frame 90 × 90 with a 10-unit radius and an 8-unit stroke; stem from y84 to the fork at y60; branches to (28, 26) and (72, 26) with round caps; diamond 22 wide and 26 tall, centred on the fork, saffron (`.mark-diamond` in `apps/app/src/ui/components.css`) with an outline in the text colour. The diamond stays saffron on every ground, and its outline keeps it visible.


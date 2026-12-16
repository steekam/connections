---
name: Tawi site
description: The landing page and Help pages for Tawi, layered on the root DESIGN.md.
colors:
  cotton: "#fbf8f5"
  clay: "#eee2da"
  soot: "#221a1b"
  madder: "#6d1f2e"
  night: "#172f2c"
  pale: "#f6ece4"
  soot-muted: "#55464a"
  night-muted: "#c9d5d0"
typography:
  hero:
    fontFamily: "Archivo Variable, Arial Narrow, sans-serif"
    fontSize: "clamp(34px, 5.4vw, 56px)"
    fontWeight: 640
    lineHeight: 1.15
    letterSpacing: "-0.01em"
  section:
    fontFamily: "Archivo Variable, Arial Narrow, sans-serif"
    fontSize: "clamp(28px, 3.6vw, 34px)"
    fontWeight: 640
    lineHeight: 1.15
    letterSpacing: "-0.01em"
  say:
    fontFamily: "IBM Plex Sans Variable, Tawi Hooked Letters, system-ui, sans-serif"
    fontSize: "clamp(28px, 3.2vw, 34px)"
    fontWeight: 600
    lineHeight: 1.2
  lead:
    fontFamily: "IBM Plex Sans Variable, Tawi Hooked Letters, system-ui, sans-serif"
    fontSize: "20px"
    fontWeight: 400
    lineHeight: 1.5
  jina:
    fontFamily: "IBM Plex Sans Variable, Tawi Hooked Letters, system-ui, sans-serif"
    fontSize: "18px"
    fontWeight: 600
    letterSpacing: "0.09em"
rounded:
  md: "4px"
spacing:
  section: "64px"
  wrap-gutter: "20px"
  wrap-gutter-wide: "40px"
components:
  button-fill:
    backgroundColor: "{colors.madder}"
    textColor: "{colors.cotton}"
    rounded: "{rounded.md}"
    padding: "8px 24px"
    height: "48px"
  button-fill-on-night:
    backgroundColor: "{colors.pale}"
    textColor: "{colors.night}"
  hero:
    backgroundColor: "{colors.night}"
    textColor: "{colors.pale}"
  clay-band:
    backgroundColor: "{colors.clay}"
    textColor: "{colors.soot}"
  answer-card:
    backgroundColor: "{colors.cotton}"
    textColor: "{colors.soot}"
    padding: "32px 22px"
  jina-strip:
    backgroundColor: "{colors.soot}"
    textColor: "{colors.pale}"
    typography: "{typography.jina}"
    padding: "16px 24px"
  house-head:
    backgroundColor: "{colors.madder}"
    textColor: "{colors.pale}"
    padding: "16px 24px"
---

# Design System: Tawi site (landing page and Help)

This file adds the site's few rules to the root `DESIGN.md`. Everything there holds here: tokens and fonts (`packages/tokens/`), type, targets, palette, radii, rules and components. Site styles are in `apps/site/src/styles/site.css` (landing) and `help.css` (Help). Current pictures: `docs/design/screens/site/`.

## Overview

**Creative North Star: "The Kept Cloth", at the front door.**

The site is the app's calm front door, in the app's type and colours. It shows the cloth once: the hero's night field and a single pindo band over an example answer. Then it proves the product with a real-looking answer and a real household, both marked as invented, rather than with claims. A keeper deciding whether to trust Tawi, and an elder shown the page on someone's phone, should both recognise the app when they tap "Start your family".

**Key Characteristics:**
- Night green for the hero only; the rest alternates Cotton and Clay bands with rules.
- One pindo band per page, above the hero's answer card.
- The app's type: Archivo at 640 for the hero and each band's heading, Plex for everything else.
- Ruled lists and three-column ruled grids carry facts, steps and the FAQ; no cards.
- Small isometric illustrations (220px), one per band at most.

## Colors

The root palette. Night Green (#172f2c) fills the hero (`.night`) in both themes, with Pale text, Night Muted secondary text and Pale rules at 28%. Clay (#eee2da) fills alternate bands, with a rule at top and bottom. Madder (#6d1f2e) marks house headers, the answer sentence and the fill button.

### Named Rules
**The Fixed Answer Rule.** The hero answer card keeps light colours (Cotton ground, Soot text, Madder sentence) in both themes, because it stands in for a screen from the app.

**The One Field Rule.** Night green is the hero's ground and nowhere else on a page.

## Typography

The app's faces and scale. Two site-only roles:
- **Hero** (Archivo 640, clamp 34 to 56px) and **Section** (Archivo 640, clamp 28 to 34px): the page's one opening headline and each band's heading. Smaller headings, grid titles and guide-list titles use the body face at 600.
- **Jina** (Plex 600, 18px, 0.09em tracking, uppercase): the line under the answer card, and nowhere else.

The answer sentence (**Say**, Plex 600 up to 34px) and the lead paragraph (20px) sit one step above body text.

## Layout

One 1160px column (`.wrap`), 20px side padding, 40px from 900px up. Bands stand 64px apart. From 900px the hero splits 7:5 (headline, answer card), split bands 5:6, and facts, steps and houses sit in three equal columns; below 900px everything stacks. Targets are 48px with 8px gaps, as in the app.

## Elevation & Depth

Flat: no shadows. Depth comes from the hero's field and the Clay bands.

## Shapes

The root radii. The **pindo band** (`.band`, `pindo.svg`) is a 30px madder strip printed with ochre diamonds and pale chevrons. It sits once per page, above the hero's answer card; Help pages have none.

## Components

### Buttons
The fill button is Madder with Cotton text (rose with dark text in dark mode); inside the hero it turns Pale with Night Green text. The outline button is a 1.5px border in the current text colour. Both are 48px tall with 4px corners.

### Answer card (signature)
The hero's proof: the pindo band, then a Cotton panel with the question in muted text, the answer in Say type and Madder, one plain sentence explaining the link and the invented-names caption, then the Jina strip in Soot.

### Household
The father's name centred over a 1.5px rule, then three equal houses: a Madder header (house name, "first wife", "second wife", "third wife") over a Clay list of children between 1px rules.

### Ruled grids and fact lists
Three columns, each opened by a 1.5px rule with a body-face heading. Steps number themselves through a CSS counter. Fact lists and the FAQ use 1px rules between items.

### Help pages
A guide list of bordered links, numbered steps with the number in a Madder square, one screenshot per step capped at 320px, a Leaf Soft "what you should see" note, and a Clay "limits" panel. The footer sits on Cotton with a top rule.

## Do's and Don'ts

### Do:
- **Do** mark every sample name, household and answer as invented.
- **Do** show a real answer and a real household before making a claim.
- **Do** keep the hero answer card in its light colours in both themes.
- **Do** use the app's tokens and components; add a site rule only for something the app has no use for.

### Don't:
- **Don't** claim anything the root `PRODUCT.md` lists as not built.
- **Don't** add a second pindo band or a second night-green band.
- **Don't** bring back "Mtu ni watu"; the jina carries the tagline.
- **Don't** use stock photos or drawn people; illustrations are objects, at most one per band.

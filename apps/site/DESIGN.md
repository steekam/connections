---
name: Tawi site
description: The landing page and Help pages for Tawi, layered on the root DESIGN.md.
colors:
  cotton: "#fbf8f5"
  clay: "#eee2da"
  soot: "#221a1b"
  madder: "#6d1f2e"
  night: "#172f2c"
  ochre: "#d29a3a"
  pale: "#f6ece4"
  soot-muted: "#55464a"
  night-muted: "#c9d5d0"
typography:
  hero:
    fontFamily: "Archivo Variable, Arial Narrow, sans-serif"
    fontSize: "clamp(38px, 5.4vw, 68px)"
    fontWeight: 520
    lineHeight: 1.14
    letterSpacing: "-0.012em"
    fontVariation: "'wdth' 112"
  section:
    fontFamily: "Archivo Variable, Arial Narrow, sans-serif"
    fontSize: "clamp(30px, 3.6vw, 46px)"
    fontWeight: 520
    lineHeight: 1.14
    letterSpacing: "-0.012em"
    fontVariation: "'wdth' 112"
  say:
    fontFamily: "Archivo Variable, Arial Narrow, sans-serif"
    fontSize: "clamp(30px, 3.2vw, 40px)"
    fontWeight: 520
    lineHeight: 1.2
  title:
    fontFamily: "Archivo Variable, Arial Narrow, sans-serif"
    fontSize: "23px"
    fontWeight: 600
    lineHeight: 1.3
  lead:
    fontFamily: "Atkinson Hyperlegible Next Variable, Atkinson Hyperlegible, system-ui, sans-serif"
    fontSize: "22px"
    fontWeight: 400
    lineHeight: 1.6
  body:
    fontFamily: "Atkinson Hyperlegible Next Variable, Atkinson Hyperlegible, system-ui, sans-serif"
    fontSize: "20px"
    fontWeight: 400
    lineHeight: 1.6
  jina:
    fontFamily: "Archivo Variable, Arial Narrow, sans-serif"
    fontSize: "18px"
    fontWeight: 600
    letterSpacing: "0.09em"
    fontVariation: "'wdth' 125"
rounded:
  md: "4px"
spacing:
  section: "64px"
  wrap-gutter: "20px"
  wrap-gutter-wide: "40px"
components:
  button-fill:
    backgroundColor: "{colors.pale}"
    textColor: "{colors.night}"
    rounded: "{rounded.md}"
    padding: "8px 24px"
    height: "56px"
  button-outline:
    backgroundColor: "transparent"
    textColor: "{colors.pale}"
    rounded: "{rounded.md}"
    padding: "8px 24px"
    height: "56px"
  night-section:
    backgroundColor: "{colors.night}"
    textColor: "{colors.pale}"
  clay-section:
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

This file layers on the root `DESIGN.md`. Everything there holds here (palette, the Equal Houses, One Diamond and Words Too rules, radii, focus ring, the 4px grid, the shadow vocabulary) unless this file says otherwise. Tokens live in `packages/tokens/tokens.css`, with the site's type overrides at the top of `site.css`; site-only styles in `site.css` (landing) and `help.css` (Help pages).

## Overview

**Creative North Star: "The Kept Cloth", at the front door.**

The site shows the cloth unfolded once: it is where the pindo band, the night field and the one printed line (*jina*) are allowed to appear, because a visitor has not yet met the product. Its job is to earn trust from a keeper deciding whether to put their family into Tawi, and from an elder being shown the page on someone's phone. It proves the product with a real-looking answer ("Wanjiru is your second cousin.") and a real household (one father, three houses, every child in its place), both marked as invented, rather than with claims.

**Direction (agreed 2026-12-16, not yet built): quieter, like the app.** The site should read as the calm front door to the app, not a separate, louder voice. That means fewer fields of colour, the pindo band used once, and the app's type. The messaging is being rethought at the same time, so this file records what ships today and marks where it is expected to move.

**Key Characteristics (as shipped):**
- Alternating full-width bands: night green for the opening, the couple check and the close; cotton and clay between.
- The hero pairs the headline with an answer card framed by the pindo band and a jina strip.
- Ruled lists and three-column ruled grids carry facts, steps and the FAQ; no cards.
- Isometric illustrations, small (220px), one per section at most.

## Colors

The root palette, used in larger fields than the app allows.

### Primary
- **Night Green** (#172f2c): whole sections (`.night`): the hero, the couple check and the closing call to action, in both themes. Text on it is Pale (#f6ece4), secondary text Night Muted (#c9d5d0), and rules Pale at 28%.
- **Clay** (#eee2da): alternate sections (`.clay`) and the body of each house.
- **Madder** (#6d1f2e): house headers and the answer sentence on the hero card.

### Named Rules
**The Fixed Answer Rule.** The hero answer card keeps light colours (Cotton ground, Soot text, Madder sentence) in both themes, because it stands in for a screen from the app.

## Typography

**Display Font:** Archivo Variable at 112% width and weight 520, for every heading (h1, h2, h3, the answer sentence, the brand).
**Body Font:** Atkinson Hyperlegible Next at 20px with 1.6 leading; the lead paragraph is 22px.

### Hierarchy
- **Hero** (520, clamp 38 to 68px, 1.14): the one opening headline.
- **Section** (520, clamp 30 to 46px): one per band.
- **Say** (520, clamp 30 to 40px, 1.2): the answer sentence.
- **Title** (600, 23px, 1.3): items within a three-column grid.
- **Body** (400, 20px, 1.6, measure 34em) and **Lead** (22px).
- **Meta** (18px, Soot Muted): captions and "Example with invented names."
- **Jina** (600, 18px, 125% width, 0.09em tracking, uppercase): the printed line under the answer card only.

**Known drift (recorded 2026-12-16).** The site's type predates the app's polish pass of 2026-12-06 and still uses the old elder-first profile: Atkinson at 20px, and Archivo stretched to 112% at weight 520 for every heading. The root `DESIGN.md` rejects stretched Archivo and puts headings below the title in the body face. Bringing the site to the app's type (Plex body at 18px, Archivo at 100% and 640 for the one headline per band) is part of the quieter direction and has not been done.

## Layout

A single 1160px column (`.wrap`) with 20px side padding, 40px from 900px up. Sections stand 64px apart vertically; the hero has 48px to 96px. From 900px: the hero splits 7:5 (headline and answer card), split sections 5:6, and facts, steps and the three houses sit in three equal columns. Below 900px everything stacks. Targets are 56px throughout, matching Simple mode, not the app's 48px default. Smooth scrolling is on unless reduced motion is set.

## Elevation & Depth

Flat. The site uses no shadows; depth comes from the alternating section grounds and the night field.

## Shapes

The root radii, with one addition: the **pindo band** (`.band`), a 30px madder strip printed with ochre diamonds and pale chevrons (`pindo.svg`), used along one edge only. It currently appears twice: above the hero answer card and above the closing section.

## Components

### Buttons
On night ground: **Fill** is Pale with Night Green text; **Outline** is a 1.5px Pale border on transparent. Both 56px tall, 4px corners, Label weight. The site has no Madder button.

### Answer card (signature)
The hero's proof: the pindo band on top, a Cotton panel with the question in Meta ("Who is Wanjiru to me?"), the answer in Say type and Madder, one plain sentence explaining the link, and the invented-names caption; then the Jina strip in Soot with the tagline "Know your people" in uppercase.

### Household
The father's name centred over a 1.5px Soot rule, then three equal houses: each a Madder header (house name, then "first wife", "second wife", "third wife") over a Clay body listing the children between 1px rules.

### Ruled grids and fact lists
Three columns, each opened by a 1.5px rule in the text colour with a Title-type heading. Steps number themselves through a CSS counter ("1. ", "2. "). Fact lists and the FAQ use 1px rules between items.

### Help pages
Built on the same tokens. A guide list of bordered links with Archivo titles, numbered steps whose number sits in a Madder square, one screenshot per step capped at 320px, a Leaf Soft "what you should see" note, and a Clay "limits" panel.

## Do's and Don'ts

### Do:
- **Do** mark every sample name, household and answer as invented.
- **Do** show a real answer and a real household before making a claim.
- **Do** keep the hero answer card in its light colours in both themes.
- **Do** keep 56px targets on the site.
- **Do** move toward the app's type and fewer fields of colour when a section is reworked.

### Don't:
- **Don't** claim anything the root PRODUCT.md lists as not built (printing, photos, voice, read aloud, cross-family matching).
- **Don't** use the pindo band more than once per page in new work.
- **Don't** bring back "Mtu ni watu"; the jina carries the tagline.
- **Don't** use stock photos or drawn people; illustrations are objects, at most one per section.

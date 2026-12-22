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
    fontSize: "clamp(44px, 5.6vw, 72px)"
    fontWeight: 640
    lineHeight: 1.15
    letterSpacing: "-0.01em"
  section:
    fontFamily: "Archivo Variable, Arial Narrow, sans-serif"
    fontSize: "clamp(28px, 3.4vw, 40px)"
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
  shot:
    rounded: "8px"
    width: "390px"
---

# Design System: Tawi site (landing page and Help)

This file adds the site's few rules to the root `DESIGN.md`. Everything there holds here: tokens and fonts (`packages/tokens/`), type, targets, palette, radii, rules and components. Site styles are in `apps/site/src/styles/site.css` (landing) and `help.css` (Help). Current pictures: `docs/design/screens/site/`.

## Overview

**Creative North Star: "The Kept Cloth", at the front door.**

The site is the app's calm front door, in the app's type and colours. It follows one invented family from a question to its answer, and pictures of the real app are the evidence. A keeper deciding whether to trust Tawi, and an elder shown the page on someone's phone, should both recognise the app when they tap "Start your family".

**Key Characteristics:**
- Night green opens and closes the landing page; Cotton and Clay bands alternate between.
- One pindo band per page, above the hero's answer.
- The app's type: Archivo at 640 for the hero and each band's heading, Plex for everything else.
- Every section but the questions and the closing band shows a real screen, drawn by `mise run screens`.
- One drawing, `Kept.astro`, in the privacy band, for what no screen can show: the team holds only a locked copy.
- No other illustrations, and no text columns standing in for a screen.

## Colors

The root palette. Night Green (#172f2c) fills the hero and the closing band (`.night`) in both themes, with Pale text, Night Muted secondary text and Pale rules at 28%. Clay (#eee2da) fills alternate bands, with a rule at top and bottom. Madder (#6d1f2e) marks the fill button.

### Named Rules
**The Real Screen Rule.** A picture of the app is never edited or redrawn in HTML. Landing pictures follow the visitor's light or dark setting; Help pictures are drawn in light only.

**The Bookend Rule.** Night green is the ground of the hero and of the landing page's last band, and nowhere else.

## Typography

The app's faces and scale, in rem so the browser's font size applies; px here are at its default of 16px. One site-only size:
- **Hero** (Archivo 640, clamp 44 to 72px) and **Section** (Archivo 640, clamp 28 to 40px): the page's one opening headline and each band's heading. Smaller headings, grid titles and guide-list titles use the body face at 600.

The Help footer's line (**Say**, Plex 600 up to 34px) and the lead paragraph (20px) sit above body text.

## Layout

One 1160px column (`.wrap`), 20px side padding, 40px from 900px up. Bands have 48px of padding, 96px from 900px up. From 700px words sit beside a picture, the two relative screens beside each other and the two Simple mode pictures side by side; the tree sits above the list until 900px, then beside it. Below 700px everything stacks, and the tree is a shorter crop, the whole width down to the wives, so that no house is cut. Targets are 48px with 8px gaps, as in the app.

## Elevation & Depth

Flat: no shadows. Depth comes from the hero's field and the Clay bands.

## Shapes

The root radii. The **pindo band** (`.band`, `pindo.svg`) is a 30px madder strip printed with ochre diamonds and pale chevrons. It sits once per page, above the hero's answer; Help pages have none.

## Components

### Buttons
The fill button is Madder with Cotton text (rose with dark text in dark mode); on night green it turns Pale with Night Green text. The outline button is a 1.5px border in the current text colour. Both are 48px tall with 4px corners.

### Picture of the app (signature)
`Shot.astro`. Flat, 1px rule, 8px corners, no phone frame, never wider than 390px, so its words stay near the size the app draws them. It serves lossless WebP, light or dark, and can take a tighter crop for phones. The tree is the exception: 691px on a wide screen, and on a phone its top, edge to edge. Simple mode is shown as one row and button, without it and with it.

### Hero answer
The pindo band sits on the app's own answer screen, whose night field joins the hero's, so the page itself seems to answer. The note that the family is invented is its caption, once per page.

### Relative's panel
A ruled panel, "Did a relative send you a link?", reached from the first screen, under the review picture from 700px. It is quieter than "Start your family" and links to the guide for each kind of link.

### Fact list and questions
1px rules between items. Each question is a native `<details>` with a drawn chevron, in two columns from 700px. They come from `src/lib/questions.ts`, which also feeds the FAQ data.

### Help pages
A guide list of bordered links, numbered steps with the number in a Madder circle, one screenshot per step capped at 320px, a Leaf Soft "what you should see" note with a full Leaf rule, and a Clay "limits" panel. The footer sits on Cotton with a top rule.

## Do's and Don'ts

### Do:
- **Do** say once, near the first picture, that the family is invented.
- **Do** show the screen before describing it.
- **Do** check every claim against `docs/design/site-claims.md`.
- **Do** use the app's tokens and components; add a site rule only for something the app has no use for.

### Don't:
- **Don't** claim anything the root `PRODUCT.md` lists as not built.
- **Don't** add a second pindo band, or night green between the hero and the last band.
- **Don't** bring back "Mtu ni watu".
- **Don't** use stock photos or drawn people.

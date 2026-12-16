---
name: Tawi
description: A private family record. Know your people.
colors:
  cotton: "#fbf8f5"
  clay: "#eee2da"
  soot: "#221a1b"
  madder: "#6d1f2e"
  madder-deep: "#561823"
  night: "#172f2c"
  ochre: "#d29a3a"
  pale: "#f6ece4"
  surface: "#ffffff"
  soot-muted: "#55464a"
  rule: "#d3c3ba"
  control-edge: "#857175"
  night-muted: "#c9d5d0"
  leaf: "#1d6347"
  leaf-soft: "#dfeae2"
  danger: "#a3151b"
  danger-soft: "#f6dcd9"
  focus-blue: "#0b5fff"
  selection: "#ebc98e"
  line-unknown: "#7d6a6e"
typography:
  display:
    fontFamily: "Archivo Variable, Arial Narrow, sans-serif"
    fontSize: "28px"
    fontWeight: 640
    lineHeight: 1.15
    letterSpacing: "-0.01em"
  reveal:
    fontFamily: "Archivo Variable, Arial Narrow, sans-serif"
    fontSize: "44px"
    fontWeight: 640
    lineHeight: 1.15
    letterSpacing: "-0.01em"
  headline:
    fontFamily: "IBM Plex Sans Variable, Tawi Hooked Letters, system-ui, sans-serif"
    fontSize: "20px"
    fontWeight: 600
    lineHeight: 1.3
  body:
    fontFamily: "IBM Plex Sans Variable, Tawi Hooked Letters, system-ui, sans-serif"
    fontSize: "18px"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "IBM Plex Sans Variable, Tawi Hooked Letters, system-ui, sans-serif"
    fontSize: "18px"
    fontWeight: 600
    lineHeight: 1.2
  chart-date:
    fontFamily: "IBM Plex Sans Variable, Tawi Hooked Letters, system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.3
  body-simple:
    fontFamily: "Plex Figures, Atkinson Hyperlegible Next Variable, IBM Plex Sans Variable, system-ui, sans-serif"
    fontSize: "20px"
    fontWeight: 400
    lineHeight: 1.55
rounded:
  sm: "4px"
  md: "4px"
  lg: "8px"
  pill: "999px"
spacing:
  "1": "4px"
  "2": "8px"
  "3": "12px"
  "4": "16px"
  "5": "24px"
  "6": "32px"
  "7": "48px"
  "8": "64px"
  "9": "96px"
components:
  button-primary:
    backgroundColor: "{colors.madder}"
    textColor: "{colors.cotton}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    padding: "12px 24px"
    height: "48px"
  button-primary-hover:
    backgroundColor: "{colors.madder-deep}"
  button-secondary:
    backgroundColor: "transparent"
    textColor: "{colors.soot}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    padding: "12px 24px"
    height: "48px"
  button-danger:
    backgroundColor: "{colors.danger}"
    textColor: "{colors.surface}"
    rounded: "{rounded.md}"
    padding: "12px 24px"
    height: "48px"
  field-input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.soot}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    padding: "8px 16px"
    height: "48px"
  list-row:
    textColor: "{colors.soot}"
    typography: "{typography.label}"
    height: "64px"
  appbar-night:
    backgroundColor: "{colors.night}"
    textColor: "{colors.pale}"
  tabbar:
    backgroundColor: "{colors.soot}"
    textColor: "{colors.pale}"
    height: "56px"
  toast:
    backgroundColor: "{colors.night}"
    textColor: "{colors.pale}"
    rounded: "{rounded.md}"
    padding: "8px 8px 8px 16px"
  chart-card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.soot}"
    rounded: "6px"
  tree-chip:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.soot}"
    rounded: "{rounded.sm}"
    padding: "0 16px"
    height: "48px"
---

# Design System: Tawi

This file is the shared base for every Tawi surface and the full record for the app (`apps/app`). The marketing site and Help pages layer their own rules on top in `apps/site/DESIGN.md`. Colour and type tokens come from `packages/tokens/tokens.css` ("Pindo") and the shared font faces from `packages/tokens/fonts.css`, which `apps/app` and `apps/site` both import; app-only tokens live in `apps/app/src/ui/base.css`. Current pictures of every screen are in `docs/design/screens/` (`mise run screens` redraws them). The code is the record where this file and a screen disagree.

## Overview

**Creative North Star: "The Kept Cloth"**

A kanga is the printed cloth East African families give at births, weddings and funerals and pass down. It has three parts: a dyed border (*pindo*), a quiet field (*mji*) and one printed line of words (*jina*). Tawi borrows that structure, toned down to suit a record people return to for years: a calm cotton field, ink set in plain adult type, one dyed edge per screen at most, and one line that matters. The record is something a family keeps, not something it plays with.

The look was arrived at by subtraction. The first build used saffron blocks, a zig-zag frame on every screen and heavy condensed headings, and a critique judged it a school app or games menu. Pindo replaced it with muted madder and night green, thin rules and one display line per screen. A second critique found the elder accommodations had become the default for everyone, so the interface read as a kiosk; the default now serves the keeper and Simple mode carries the elder profile.

Rejected looks, confirmed in `docs/design/`: saffron as a block colour; a frame or band on every screen; ultra-heavy condensed or stretched display type; thick outlines around every card; coloured icon tiles; saturated pill toggles; initials discs and placeholder silhouettes for people; percentages set as headlines; the beige "heritage" genealogy look; a records-office coldness.

**Key Characteristics:**
- Ink on cotton, with madder as the one dyed accent and night green as the one deep field.
- One display line per screen; everything else in the body face.
- Thin rules and lists, not cards and boxes.
- Two profiles: the keeper's default and the elder's Simple mode, one switch apart.
- Light first, for daylight glare on a mid-range phone; dark mode follows the same contrast rules.

## Colors

A muted, cloth-dyed palette: soot ink on cotton, madder for action and the "you" accent, night green for the few deep fields, ochre kept to a single diamond. Each role token holds its light and dark value in one `light-dark()` pair; browsers without `light-dark()` get the light palette.

### Primary
- **Madder** (#6d1f2e): primary buttons, links that act, the selected tab underline, the "you" card on the tree, and every house header. Deepens to **Madder Deep** (#561823) on hover. In dark mode the accent role becomes a pale rose (#edb4ae) while house headers stay madder.

### Secondary
- **Night Green** (#172f2c): the deep field. Home's header, toasts, and the relationship answer sit on it, with **Pale** (#f6ece4) text and **Night Muted** (#c9d5d0) secondary text. It is the same in both themes.

### Tertiary
- **Ochre** (#d29a3a): ornament only. The diamond at the fork of the mark, and the diamonds of the printed pindo band. Never text, never a fill behind text on a light ground.

### Neutral
- **Cotton** (#fbf8f5): the page ground.
- **Surface** (#ffffff): inputs, dialogs, menus, chart cards.
- **Clay** (#eee2da): the sunk surface; selected choices, highlighted menu items, quiet panels such as "Save your recovery page".
- **Soot** (#221a1b): body text (16.1:1 on cotton), strong borders, the tab bar.
- **Soot Muted** (#55464a): secondary text (8.4:1 on cotton).
- **Rule** (#d3c3ba): list dividers and the header's bottom edge.
- **Control Edge** (#857175): the 1.5px border of inputs, choices and chips.

### Status and relationship lines
- **Leaf** (#1d6347) with **Leaf Soft** (#dfeae2): saved states, switches that are on, adopted lines and tags.
- **Danger** (#a3151b) with **Danger Soft** (#f6dcd9): errors and destructive buttons only.
- **Focus Blue** (#0b5fff): the 3px focus ring everywhere; on night ground the ring turns Pale.
- **Selection** (#ebc98e): text selection.
- Relationship lines: biological in Soot (solid), partner in Madder, adopted in Leaf (dashed), unknown in #7d6a6e (dotted). Line style always differs as well as colour.

### Named Rules
**The Equal Houses Rule.** Every co-wife's house header uses the same colour (`--color-house`, Madder). Colour, size and order never rank wives, children or lines of descent.

**The One Diamond Rule.** Ochre appears as a small diamond and nowhere else in the app. If ochre covers more than a mark's worth of a screen, it is wrong.

**The Words Too Rule.** Colour never carries meaning alone; every relationship has a label and a line style, and every state has words.

## Typography

**Display Font:** Archivo Variable at 100% width (fallback Arial Narrow), for the screen title and the family name only. Calm, engineered and adult.
**Body Font:** IBM Plex Sans Variable, with a 4 kB Noto Sans subset ("Tawi Hooked Letters") for Hausa ɓ ɗ ƙ ƴ and Yoruba ṣ. Plex keeps I, l and 1 apart and has a plain zero, which matters for names and dates.
**Simple mode font:** Atkinson Hyperlegible Next, with Plex's digits ("Plex Figures", because Atkinson's slashed zero reads as Ø in a date) and Plex as the fallback for Kikuyu Ũ ĩ.

### Hierarchy
- **Display** (640, 28px, 1.15, -0.01em): the screen title, one per screen.
- **Reveal** (640, 44px, 1.15): the relationship answer and the couple-check verdict, the one authored moment. At Biggest a long verdict may wrap to five lines; it never scrolls sideways.
- **Headline** (600, 20px, 1.3): section headings, in the body face.
- **Body** (400, 18px, 1.5, measure 36em): all reading text.
- **Label** (600, 18px): names, buttons, form labels. Tabs and toolbar words use 500.
- **Chart date** (400, 16px): dates on tree cards only; the chart zooms. Nothing else a person must read goes below 18px.

Writing size scales every step: "Bigger" gives a 24px body and "Biggest" 28px. Simple mode resets the scale to a 20px body with a 1.25 ratio (20, 25, 31, 39, 49px), leading 1.55 and labels at 700; its Bigger and Biggest give 24px and 28px.

### Named Rules
**The One Voice Rule.** Only the screen title speaks in the display face. Section headings, card titles and dialog titles use the body face at 600.

**The No Headline Numbers Rule.** A percentage or count never becomes the headline. The sentence leads; numbers sit in body text.

## Layout

Phone first, built for 390px and checked at 1280px. Content columns are narrow and centred: the header content caps at 880px, pinned action bars at 640px, dialogs at 520px and sheets at 640px. The page gutter is 16px.

Spacing follows a 4px grid (4, 8, 12, 16, 24, 32, 48, 64, 96). Targets are at least 48px with 8px between them; list rows are at least 64px. Simple mode raises these to 56px targets, 12px gaps and 72px rows.

Each screen does one task. Its frame is a header (title and a one-line summary), a body, and a sticky footer holding the pinned action bar above the tab bar. The tree screen is the exception (`.screen-fill`): it fits the display exactly, puts the title and the List | Tree switch on one row, and moves toasts to the top so they never cover the person's panel.

Motion is short and functional: 120ms for presses, 220ms for screen changes, 420ms for the relationship path drawing in, and 900ms for the one reveal, all on an exponential ease-out (`cubic-bezier(0.16, 1, 0.3, 1)`). Reduced motion, from the system or the app setting, sets every duration to zero.

## Elevation & Depth

Mostly flat. Structure comes from thin rules, the sunk Clay surface and the night field, not from shadows. Shadows appear only on things that float above the page.

**Shadow Vocabulary** (soft, tinted with soot):
- `--shadow-1` (`0 1px 2px rgba(34,26,27,0.08), 0 2px 6px rgba(34,26,27,0.06)`): small floating controls on the tree.
- `--shadow-2` (`0 4px 12px rgba(34,26,27,0.1), 0 2px 4px rgba(34,26,27,0.06)`): raised panels on the tree and a few screen panels.
- `--shadow-3` (`0 12px 32px rgba(34,26,27,0.16), 0 4px 8px rgba(34,26,27,0.08)`): dialogs, sheets, menus and toasts.

The modal backdrop is soot at 62% (`rgba(20,12,13,0.62)`). In dark mode shadows turn to plain black at 40 to 55%.

### Named Rules
**The Float Only Rule.** A shadow means the thing sits above the page and will go away. Cards, rows and sections in the page never cast one.

## Shapes

Nearly square. Inputs, chips and buttons use a 4px radius; cards, sheets, dialogs, menus and Simple-mode choices use 8px; tree cards use 6px. The pill radius is kept for the switch track only.

Borders are thin and purposeful: 1px rules between list rows, 1.5px edges on controls in Control Edge, and a strong Soot edge for the search field and anything selected. Selection adds an inset 2px Soot ring on a Clay ground rather than a colour change. The only decorative edge is the pindo: the dyed madder band on the welcome screen. The diamond band is not used in the app.

## Components

### Buttons
Plain, square-cornered and confident. 48px tall (56px in Simple mode), 12px by 24px padding, Label type, and a 1px press-down on `:active`.
- **Primary:** Madder with Cotton text; Madder Deep on hover.
- **Secondary:** transparent with a 1.5px Soot border; a 7% soot wash on hover.
- **Quiet:** underlined text, the same wash on hover.
- **Danger:** Danger red with white text, for destructive steps only.
- **Disabled:** 55% opacity and a not-allowed cursor.
- **Focus:** the 3px Focus Blue ring, offset 3px.

### Icon buttons
24px icons (28px in Simple mode) in a 48px square, with an optional caption under the icon. The header shows words, not icons, except Back and Saved. In Simple mode every icon carries its word.

### Inputs
A white field with a 1.5px Control Edge border and 4px corners, 48px tall, with the label in Label type above and a hint in Soot Muted below. Focus darkens the border to Soot and shows the ring. An invalid field turns the border Danger and shows a bold error line beneath. The search field is the strong variant: a 1.5px Soot border, a magnifier, and its own clear button.

### Lists and rows
The main way information is laid out. A row is at least 64px, divided by 1px Rule lines, with a title in Label type and a detail line in Soot Muted. Hovering underlines the title; pressing washes the row.

### Choices, listboxes and switches
Radio choices and listbox items are bordered tiles (1.5px Control Edge, 4px corners) that wrap side by side, and stack full-width in Simple mode with larger radios. Selected: Soot border, Clay ground, inset 2px Soot ring. The switch is the one pill: an 80px track that fills Leaf when on.

### Navigation
- **Header:** a light bar with a 1px Rule bottom edge, holding the title and its summary. Home alone wears the night field, with Pale text; in Simple mode Home's header is light like every other screen.
- **Tab bar:** Family, Search, Connections, Me. A Soot bar with Pale words and no icons; the current tab is set in 600 with a 2px underline.
- **View switch:** List | Tree, with a 3px Madder underline on the current view.
- **Tabs inside a screen:** equal-width words over a 1px rule, with a 3px Madder underline on the selected tab.

### Dialogs, sheets and menus
White, 8px corners, `--shadow-3`. On a phone they arrive as bottom sheets with square bottom corners and safe-area padding; on wider screens dialogs centre and fade up 12px. Dialog titles use Headline type.

### Disclosure
A full-width 48px row with a 1.5px Control Edge border and the label in Label type, with a chevron that turns when open. It folds the less-used fields of a form ("Other names", "How they are together", "Adopted, step or foster child?"), closed by default.

### Notice panel
A Clay panel with a Madder headline in Headline type, one or two plain sentences and its actions, the main one first. It carries one thing the person should do soon, such as "Save your recovery page" on Home.

### Simple-mode Home
In Simple mode Home is the family list itself (`ListScreen` with `home`): the "Find a relative" field, the "Save your recovery page" notice and answers waiting when they apply, and "How are we related?" and "Share with a relative" rows (the latter for keepers) on top, then one person and their relatives grouped by house, with "See all about" that person below.

### Toast with Undo
A night-green bar with Pale text, a hairline edge and an underlined Undo action. It sits above the action bar, moves to the top on the tree, and hides while a menu or sheet is open so it never covers a choice.

### Welcome example
The welcome screen's relationship example sits on the night field with hairline Pale rules and no shadow. The shared relative is a Clay chip with a Madder left edge; the fork and the connecting lines are thin Pale rules.

### Tree chart (signature)
A document, not a diagram of heavy boxes. Each person is a white card with a 1px Control Edge outline and 6px corners: the name in Label type, years in Chart date type. The current person gets a 2.5px Soot outline, "you" a 3px Madder outline, and the head of a household a faint madder tint (`color-mix` 9% accent into surface). People unrelated to the selected person turn muted in colour, not in opacity, so the words stay readable. Each house is a column under a ruled household line; all house labels look the same. Lines follow the relationship-line colours and styles, and the key explains them in words.

### Tree chips
48px bordered chips (1.5px Control Edge, 4px corners) in a scrolling row, one per house. The pressed chip takes a Madder border on the faint madder tint.

### Illustrations
Eleven small isometric drawings from `@tawi/illustrations`, recoloured to Pindo with thin lines and muted two-tone fills. Each is a real object that explains one idea. They appear only on empty screens and capped at 320px wide, never as decoration on working screens and never as people. The one exception is the Welcome thread (`apps/app/src/ui/welcome-thread.tsx`). Welcome is the first screen and is not empty, so it gets one ochre thread through three generations of plain cards: it says "family" without drawing anyone's relatives.

## Do's and Don'ts

### Do:
- **Do** keep one display line per screen: the title, in Archivo at weight 640.
- **Do** give every house header Madder (`--color-house`), whatever the order or number of wives.
- **Do** keep targets at 48px with 8px gaps by default, and 56px with 12px gaps in Simple mode.
- **Do** lay out people and choices as ruled lists before reaching for cards.
- **Do** pair every colour signal with a word or a line style.
- **Do** lead a result with its sentence and keep percentages in body text.
- **Do** show a plain "Add a photo" action where a photo would go, never a placeholder picture or initials.
- **Do** keep reading text at 18px or larger; only tree-card dates go to 16px.

### Don't:
- **Don't** use Ochre for text or as a block fill; it is the diamond only.
- **Don't** put the diamond band or any frame on app screens; the pindo appears once, on the welcome screen.
- **Don't** stretch Archivo or set it heavier than 640.
- **Don't** add shadows to in-page cards, rows or sections.
- **Don't** draw people as initials discs or silhouettes.
- **Don't** use colour, size or position to rank wives, children or lines of descent.
- **Don't** use the pill radius anywhere but the switch.

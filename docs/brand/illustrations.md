# Illustrations

Four isometric drawings for the app's empty and error screens. Each is a real object whose form
explains the idea. They live in `packages/illustrations` (`@tawi/illustrations`).

- Gallery: [`packages/illustrations/preview.html`](../../packages/illustrations/preview.html) (open it in a browser)

## How they were made

- **Method:** the [Anatomy](https://github.com/wheresryan22/anatomy) skill. The repository was
  cloned and its `SKILL.md` and references followed; it is not installed as an agent skill. Its
  drawing kit (`iso-kit.mjs`, `lathe.mjs`, `tube.mjs`, MIT, commit `1482e84`) is vendored in
  `packages/illustrations/vendor/anatomy/` and only the build scripts use it.
- **Look:** [Overflow Design's isometric set](https://overflow.design/isometric) was the visual
  reference: thin even lines, rounded solids, one object per tile with room around it. We use its
  two-tone, filled look rather than its bare stroke style, because filled shapes are easier to see
  for weak eyes.
- **Where we depart from Anatomy:** Anatomy aims at dense, interactive machines in a titled card
  with a live readout. These are small, calm, decorative pictures, so they have no card text, no
  readout, no pointer interaction and fewer parts. Anatomy's geometry audit and line-end checks
  were **not** run: they only work on pages built with Anatomy's own page format. The drawings were
  checked by eye at 2 to 3 times size, in both themes and at several moments of motion.

## Rules the set follows

| | |
|---|---|
| Camera | 45° azimuth, 30° elevation, parallel projection |
| Scale | one world unit is one SVG unit in every drawing |
| Canvas | `viewBox="0 0 288 240"` (6:5) |
| Lines | 1.25 px outline that does not scale with the drawing; 0.75 px creases |
| Shading | top, lit side, shaded side, with two mixed steps on curved parts |
| Motion | one entrance of at most about 3.5 s, eased with `--ease-in-out`; no motion under `prefers-reduced-motion` |
| People | head and shoulders with no face |

The drawing at rest is always the final frame, so reduced motion, `motion="off"` and printing show
the finished picture.

## Colours

The stylesheet reads the app's tokens from `packages/tokens/tokens.css` and falls back to the same
values if they are missing. It follows `data-theme` on `<html>`, then the operating system.

| Material | Source | Used for |
|---|---|---|
| Line | `--color-text` | every outline |
| `paper`, `mist` | `--color-surface`, `--color-surface-sunk` | bases, plates, frames |
| `saffron` | `--color-frame` | the one part to look at |
| `leaf` | `--color-success` | plants, "approved" |
| `red` | `--color-danger` | the kanga tie |
| `deep` | indigo shades set in the package | structure |
| `sand` | wood and sisal shades set in the package (no token) | branches, stool |
| `print` | white shades, kept light in dark mode | picture frames |

Outlines carry the shapes: about 15:1 against the light background and 9:1 against the dark one.
Saffron on the light background has low contrast on its own, so every saffron part is outlined.

## Using them

```tsx
import { EmptyTree, NoResults } from '@tawi/illustrations'

<EmptyTree size={280} />
<NoResults theme="light" title="Nobody found" />
```

| Prop | Default | Meaning |
|---|---|---|
| `size` | `320` | width in px or any SVG length; height follows; never wider than its container |
| `theme` | `auto` | `light` or `dark` forces a palette |
| `motion` | `once` | `once`, `loop` or `off` |
| `title` | none | without it the picture is `aria-hidden`; with it, `role="img"` |
| `framed` | `false` | adds the saffron kanga border |
| `class` | none | extra class |

- **Say it in words too.** The pictures are decoration. The screen's own text must carry the
  meaning.
- **Size:** 240 to 320 px on onboarding and empty states. Below about 160 px, small parts (the
  empty frames) stop reading.
- **Loops:** use `motion="loop"` only while something is really happening, and remove it when it
  ends. A loop that stays on screen needs a way to stop it (WCAG 2.2.2).
- **Interaction:** none. No picture is a button; put the action in a button below it. To replay an
  entrance, remount the component.
- **Plain SVG:** `@tawi/illustrations/svg/<name>.svg` carries its own styles, for the marketing
  site or documents.

## Size on the wire

Each SVG file is 6 to 16 KB gzipped (the budget is 25 KB, and a test enforces it). Each component
is 4 to 14 KB gzipped and only imported ones are bundled; all four together are far under 92 KB.
The shared stylesheet is about 4 KB gzipped. No raster images and no WebGL.

## The pieces

### Welcome thread (not in the package)
- **Drawing:** one ochre thread strung through three generations of small cards, like beadwork. The
  madder diamond is you. It is not an isometric object and has no animation.
- **Code:** `apps/app/src/ui/welcome-thread.tsx`, shown by `IllustrationSlot name="welcome"`. It
  is drawn for the night field, so its colours are the same in both themes.
- **Why:** the family is a line that runs through people, and the first screen should not show
  portraits of people who are not yours (DESIGN.md, Illustrations).
- **Screens:** 1 Welcome.

### `EmptyTree` (`empty-tree`)
- **Object:** a seedling in a clay pot on a three-legged family stool.
- **Why:** the tree has not grown yet, but it already has a seat of honour: add the first person.
- **Screens:** 4 Home with no tree; 5 Tree view empty state.
- **Motion:** the stem rises and the leaves open.

### `NoSharedTrees` (`no-shared`)
- **Object:** a transistor radio with its aerial up.
- **Why:** it is listening. When a relative shares a tree, it will come through.
- **Screens:** Connections tab "Shared with me"; Groups (16) empty state.
- **Motion:** the tuning needle sweeps once and the signal rings appear.

### `NoResults` (`no-results`)
- **Object:** a magnifying glass over branches whose picture frames are empty.
- **Why:** you looked, and nobody by that name is hanging there yet.
- **Screens:** 12 Search with no results; 17 "No connection found".
- **Motion:** the glass travels across the branches and rests.

### `SomethingWentWrong` (`error`)
- **Object:** a branch bound with a strip of kanga, its forked prop going back underneath.
- **Why:** something slipped, it is being put right, and the tree is fine.
- **Screens:** save, sync and print errors; broken invite link.
- **Motion:** the prop swings back and the branch lifts.

## Changing a drawing

Edit `packages/illustrations/scripts/figures/<name>.mjs`, then run
`pnpm --filter @tawi/illustrations build:art`. The build rewrites the SVG files, the components,
the stylesheet and the gallery, and fails if a drawing no longer fits the shared canvas. Do not
edit the generated files.

## Still open

- The cultural review in `identity.md` should include these: the stool and the kanga tie.
- Weakest pieces: the error branch (the crack itself does not show, only the tie and prop) and the
  search magnifier (its empty frames become dots when small).

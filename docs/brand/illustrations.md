# Illustrations

Eleven isometric drawings, one per idea the app has to explain. Each is a real object whose form
explains the idea. They live in `packages/illustrations` (`@tawi/illustrations`).

- Gallery: [`packages/illustrations/preview.html`](../../packages/illustrations/preview.html) (open it in a browser)
- Screenshots: [light](illustrations/light.png), [dark](illustrations/dark.png), [offline and proposed states](illustrations/states.png)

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
| `red` | `--color-danger` | the recovery page and the kanga tie |
| `deep` | indigo shades set in the package | structure |
| `sand` | wood and sisal shades set in the package (no token) | branches, basket, stool |
| `print` | white shades, kept light in dark mode | printed pages, envelopes, tags |

Outlines carry the shapes: about 15:1 against the light background and 9:1 against the dark one.
Saffron on the light background has low contrast on its own, so every saffron part is outlined.

## Using them

```tsx
import { EmptyTree, SyncSorter, YouAreRelated } from '@tawi/illustrations'

<EmptyTree size={280} />
<SyncSorter state="offline" size={200} />
<YouAreRelated theme="light" title="You are related" />
```

| Prop | Default | Meaning |
|---|---|---|
| `size` | `320` | width in px or any SVG length; height follows; never wider than its container |
| `theme` | `auto` | `light` or `dark` forces a palette |
| `motion` | `once` | `once`, `loop` or `off` |
| `title` | none | without it the picture is `aria-hidden`; with it, `role="img"` |
| `framed` | `false` | adds the saffron kanga border |
| `class` | none | extra class |
| `state` | first listed | `SyncSorter`: `syncing`, `offline`. `SamePerson`: `approved`, `proposed` |

- **Say it in words too.** The pictures are decoration. The screen's own text must carry the
  meaning, for example "Any 3 of these 5 people can help you get back in".
- **Size:** 240 to 320 px on onboarding and empty states. Below about 160 px, small parts (keys,
  the basket weave, the empty frames) stop reading.
- **Loops:** use `motion="loop"` only while something is really happening, and remove it when it
  ends. A loop that stays on screen needs a way to stop it (WCAG 2.2.2).
- **Interaction:** none. No picture is a button; put the action in a button below it. To replay an
  entrance, remount the component.
- **Saffron screens:** on the "You are related!" reveal, pass `theme="light"`.
- **Plain SVG:** `@tawi/illustrations/svg/<name>.svg` carries its own styles, for the marketing
  site or documents.

## Size on the wire

Each SVG file is 6 to 16 KB gzipped (the budget is 25 KB, and a test enforces it). Each component
is 4 to 14 KB gzipped and only imported ones are bundled; all eleven together are about 92 KB.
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

### 2. `PrivateBasket` (`private`)
- **Object:** a kiondo basket with its lid padlocked.
- **Why:** the lock and the key carry the same saffron diamond. Only the matching key opens the
  basket, as only people you share with can open your tree.
- **Screens:** onboarding "Your tree is locked"; Manage access (15); marketing privacy section.
- **Motion:** the key glides up to the lock and stops.

### 3. `RecoveryKit` (`recovery`)
- **Object:** a small safe holding the printed recovery page in its envelope, beside a rack of five
  keys, three of them saffron.
- **Why:** the page is the thing to keep safe; any three of five trusted relatives can let you in.
- **Screens:** 3 Recovery kit; 21 Account recovery.
- **Motion:** the page rises out of the envelope, then the keys drop onto their hooks.

### 4. `InviteGate` (`invite`)
- **Object:** a homestead gate swung open onto its path, with a tagged key in front.
- **Why:** inviting a relative is opening your own gate and giving them the key.
- **Screens:** 13 Share and invite; 14 Accept invite.
- **Motion:** the gate swings open and the key arrives.

### 5. `EmptyTree` (`empty-tree`)
- **Object:** a seedling in a clay pot on a three-legged family stool.
- **Why:** the tree has not grown yet, but it already has a seat of honour: add the first person.
- **Screens:** 4 Home with no tree; 5 Tree view empty state.
- **Motion:** the stem rises and the leaves open.

### 6. `NoSharedTrees` (`no-shared`)
- **Object:** a transistor radio with its aerial up.
- **Why:** it is listening. When a relative shares a tree, it will come through.
- **Screens:** Connections tab "Shared with me"; Groups (16) empty state.
- **Motion:** the tuning needle sweeps once and the signal rings appear.

### 7. `NoResults` (`no-results`)
- **Object:** a magnifying glass over branches whose picture frames are empty.
- **Why:** you looked, and nobody by that name is hanging there yet.
- **Screens:** 12 Search with no results; 17 "No connection found".
- **Motion:** the glass travels across the branches and rests.

### 8. `YouAreRelated` (`related`)
- **Object:** the Fork mark built as a standing plaque, with a relative at the end of each branch.
- **Why:** two lines of descent meet at one saffron diamond, the ancestor they share.
- **Screens:** 17 finder result and the reveal.
- **Motion:** a bead runs down each branch and the diamond answers.

### 9. `SamePerson` (`same-person`)
- **Object:** two portraits cut as puzzle pieces, one saffron and one leaf green, with a seal.
- **Why:** two families' records of one person fit together, and a person has to approve it.
- **Screens:** 18 Same-person review (`proposed`: apart, no seal); 18a Approve a link
  (`approved`: joined and sealed).
- **Motion:** the pieces slide together, then the seal lands.

### 10. `SyncSorter` (`sync`)
- **Object:** a post office pigeon-hole sorter with a courier cart on rails.
- **Why:** the cart carries your changes to their places. Offline, a pause board comes up and the
  cart waits with its letter, so nothing is lost.
- **Screens:** header cloud explainer ("Saved on this phone" / "Saved everywhere"); offline notice.
- **Motion:** the cart runs to its stop. Loop it while a sync runs; still when `offline`.

### 11. `PrintBook` (`print-book`)
- **Object:** a hand screw press and a finished book with a saffron kanga border and a central
  diamond motif.
- **Why:** you make the book yourself, on your own device.
- **Screens:** 19 Print templates and preview; marketing "Keep it on paper".
- **Motion:** the platen presses once and the book slides out.

### 12. `SomethingWentWrong` (`error`)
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

- The cultural review in `identity.md` should include these: the kiondo, stool, gate and kanga tie.
- Weakest pieces: the invite gate (the busiest at small sizes), the error branch (the crack itself
  does not show, only the tie and prop) and the search magnifier (its empty frames become dots
  when small).

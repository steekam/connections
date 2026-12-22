# Illustrations

Four isometric drawings for the app's empty and error screens. Each is a real object whose form
explains the idea. They live in `packages/illustrations` (`@tawi/illustrations`).

- Gallery: [`packages/illustrations/preview.html`](../../packages/illustrations/preview.html) (open it in a browser)

The drawing kit from [Anatomy](https://github.com/wheresryan22/anatomy) (MIT, commit `1482e84`) is vendored in
`packages/illustrations/vendor/anatomy/`; only the build scripts use it. [Overflow Design's isometric
set](https://overflow.design/isometric) was the visual reference. Ours are filled rather than bare
strokes, because filled shapes are easier to see for weak eyes.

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

The stylesheet reads the app's tokens and falls back to the same values. It follows `data-theme`, then the
operating system. Saffron marks the one part to look at. It has low contrast on a light background, so every
saffron part is outlined.

## Using them

Props and their defaults are in `packages/illustrations/src`.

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

Each SVG must stay under 25 KB gzipped; a test enforces it.

## The pieces

| Component | Object | Why | Shown when |
|---|---|---|---|
| `EmptyTree` | A seedling in a pot on a three-legged family stool | The tree has not grown yet, but it has a seat of honour | No family yet |
| `NoSharedTrees` | A transistor radio with its aerial up | It is listening for a relative to share | Nothing shared with you |
| `NoResults` | A magnifying glass over empty picture frames | You looked, and nobody by that name hangs there yet | Search or the finder finds nothing |
| `SomethingWentWrong` | A branch bound with a strip of kanga | Something slipped and is being put right | Save and sync errors, a broken link |

The welcome screen's thread is not in the package: `apps/app/src/ui/welcome-thread.tsx`. One ochre thread runs
through three generations of cards, and the madder diamond is you. It shows no portraits, because they would be of
people who are not yours.

## Changing a drawing

Edit `packages/illustrations/scripts/figures/<name>.mjs`, then run
`pnpm --filter @tawi/illustrations build:art`. The build rewrites the SVG files, the components,
the stylesheet and the gallery, and fails if a drawing no longer fits the shared canvas. Do not
edit the generated files.

## Still open

- The cultural review in `identity.md` covers the stool and the kanga tie.
- Weakest pieces: the error branch, whose crack does not show, and the magnifier, whose frames become dots when small.

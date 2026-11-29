import { silhouette } from '../lib/props.mjs'
import { capsule, circle, group, rect, wallY } from '../lib/studio.mjs'

export const meta = {
  id: 'related',
  component: 'YouAreRelated',
  title: 'The fork',
  metaphor:
    'The Tawi mark built as a standing plaque. Two relatives sit at the ends of two branches, a bead runs down each, and both arrive at one saffron diamond: the ancestor they share.',
  screens: 'Screen 17, "How are we related?" result and the "You are related!" reveal.',
  motion: 'Two beads run down the branches and the diamond answers.',
}

// The mark's 100-unit grid (docs/brand/identity.md) mapped onto an upright plane.
const SCALE = 1.7
const g = (x, y) => [(x - 50) * SCALE, 12 + (95 - y) * SCALE]

// A diamond on a wall plane leans with the wall. Raising its right point and lowering its left
// one cancels the lean, so it reads upright, like the one in the mark.
const jewelShape = (cx, cy, w, h) => [
  [cx, cy - h / 2],
  [cx + w / 2, cy + w * 0.204],
  [cx, cy + h / 2],
  [cx - w / 2, cy - w * 0.204],
]

export function draw(s) {
  const base =
    s.shadow({ x: -90, y: -30, w: 180, d: 60, r: 16 }, -4) +
    s.box({ x: -90, y: -30, z: -4, w: 180, d: 60, h: 16, r: 14, bevel: 3 }, 'mist')

  const F = wallY(0, -8, 0)
  const [left, bottom] = g(5, 95)
  const [right, top] = g(95, 5)
  const frame = s.plate(F, rect(left, bottom, right - left, top - bottom, 10 * SCALE), 'deep', {
    s1: 15,
    holes: [
      rect(
        left + 8 * SCALE,
        bottom + 8 * SCALE,
        right - left - 16 * SCALE,
        top - bottom - 16 * SCALE,
        4 * SCALE,
      ),
    ],
  })
  let pindo = ''
  for (let x = 20; x <= 80; x += 10) {
    pindo += s.decal(F, jewelShape(...g(x, 9), 7, 8), 'k-saffron', 15)
  }

  const fork = g(50, 60)
  const tips = [g(29, 29), g(71, 29)]
  const branches =
    s.plate(F, capsule(g(50, 86), fork, 12), 'deep', { s0: 2, s1: 10 }) +
    tips.map((tip) => s.plate(F, capsule(fork, tip, 12), 'deep', { s0: 2, s1: 10 })).join('')

  const medallion = ([u, v]) =>
    s.plate(F, circle(u, v, 20, 36), 'print', { s0: 3, s1: 15 }) +
    silhouette(s, F, { u, v: v - 13, w: 28, h: 27, front: 15 }) +
    group('m-print', s.rule(F, [...circle(u, v, 15.5, 36), [u + 15.5, v]], 'h', 15))

  const beads = tips
    .map(([u, v], i) => {
      const run = [(u - fork[0]) * 0.72, 0, (v - fork[1]) * 0.72]
      return s.moving(
        `rel-b${i}`,
        { from: s.shift(run), dur: 1.5, delay: 0.3 },
        s.plate(F, circle(fork[0], fork[1], 8, 20), 'saffron', { s0: 10, s1: 15 }),
      )
    })
    .join('')

  const jewel = s.moving(
    'rel-d',
    { from: 'scale(.45)', origin: s.px([fork[0], 10, fork[1]]), fade: true, dur: 0.9, delay: 1.5 },
    s.plate(F, jewelShape(fork[0], fork[1], 44, 48), 'saffron', { s0: 11, s1: 18 }),
  )

  return base + frame + pindo + branches + medallion(tips[0]) + medallion(tips[1]) + beads + jewel
}

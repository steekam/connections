import { envelope } from '../lib/props.mjs'
import { circle, rect, wallY } from '../lib/studio.mjs'

export const meta = {
  id: 'sync',
  component: 'SyncSorter',
  title: 'Pigeon-hole courier',
  metaphor:
    'A post office sorter with a little courier cart that carries your changes to their pigeon-holes. Offline, a pause board comes up and the cart waits with its letter: nothing is lost.',
  screens: 'Header cloud explainer ("Saved on this phone" / "Saved everywhere"); offline notice.',
  motion:
    'The cart runs to its stop once; motion="loop" repeats it while a sync runs. Offline: it stands still.',
}

export function draw(s) {
  const legs = [
    [-68, -42],
    [60, -42],
    [-68, -12],
    [60, -12],
  ]
    .map(([x, y]) => s.box({ x, y, w: 8, d: 8, h: 24, r: 2 }, 'deep'))
    .join('')
  const cabinet =
    s.box({ x: -72, y: -46, z: 24, w: 144, d: 46, h: 92, r: 4, bevel: 1.5 }, 'sand') +
    s.box({ x: -76, y: -49, z: 116, w: 152, d: 52, h: 8, r: 5, bevel: 2 }, 'deep')

  const F = wallY(0, 0, 0)
  let holes = ''
  const letters = new Set(['0,1', '2,1', '1,0'])
  for (let row = 1; row >= 0; row--) {
    for (let col = 0; col < 3; col++) {
      const u = -66 + col * 45
      const v = 30 + row * 43
      const hole = rect(u, v, 42, 37, 4)
      holes +=
        s.decal(F, hole, 'k-hole') +
        s.decal(
          F,
          [
            [u + 1, v + 1],
            [u + 41, v + 1],
            [u + 34, v + 8],
            [u + 8, v + 8],
          ],
          'k-crease',
        ) +
        s.loop(
          hole.map(([a, b]) => [a, 0, b]),
          'o',
        )
      if (letters.has(`${col},${row}`)) {
        holes += envelope(s, [u + 21, -3, v + 5], { w: 30, h: 19, depth: 5 })
      }
    }
  }

  const rail = (y) => s.box({ x: -92, y, z: 0, w: 184, d: 4, h: 4, r: 2 }, 'deep')
  const track =
    [-80, -26, 28, 80]
      .map((x) => s.box({ x: x - 4, y: 14, w: 8, d: 30, h: 2, r: 1 }, 'mist'))
      .join('') +
    rail(19) +
    rail(37)

  const wheel = (x, y) =>
    s.turned(
      [x, y, 9],
      [
        [0, 6],
        [4, 6],
      ],
      'deep',
      { axis: [0, 1, 0] },
    )
  const cart = s.moving(
    'sy-cart',
    {
      from: s.shift([-56, 0, 0]),
      dur: 1.8,
      delay: 0.2,
      loop: `0%,8%{transform:${s.shift([-56, 0, 0])}}45%,60%{transform:none}92%,100%{transform:${s.shift([-56, 0, 0])}}`,
    },
    wheel(-4, 15) +
      wheel(26, 15) +
      s.box({ x: -12, y: 18, z: 10, w: 46, d: 24, h: 7, r: 4, bevel: 1.5 }, 'saffron') +
      envelope(s, [11, 27, 17], { w: 36, h: 25, depth: 5 }) +
      wheel(-4, 42) +
      wheel(26, 42),
  )

  const P = wallY(94, 48, 0)
  const paddle =
    s.cylinder({ x: 94, y: 50, z: 0, r: 9, h: 4 }, 'deep') +
    s.tube(
      [
        [94, 50, 4],
        [94, 50, 34],
      ],
      3,
      'mist',
    ) +
    s.plate(P, circle(0, 52, 21, 36), 'deep', { s1: 6 }) +
    s.decal(P, rect(-9, 42, 6, 20, 2), 'k-paper', 6) +
    s.decal(P, rect(3, 42, 6, 20, 2), 'k-paper', 6)

  return (
    s.shadow({ x: -74, y: -46, w: 148, d: 46, r: 6 }) +
    legs +
    cabinet +
    holes +
    track +
    cart +
    `<g class="st-offline">${paddle}</g>`
  )
}

export function css() {
  const scope = '.tw-il[data-name=sync]'
  return [
    `${scope} .st-offline{display:none}`,
    `${scope}[data-state=offline] .st-offline{display:inline}`,
    `${scope}[data-state=offline] .a-sy-cart{animation:none}`,
  ].join('\n')
}

export const states = ['syncing', 'offline']

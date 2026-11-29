import { circle, diamond, floor, group, rect } from '../lib/studio.mjs'

export const meta = {
  id: 'print-book',
  component: 'PrintBook',
  title: 'Book press',
  metaphor:
    'A hand screw press turns loose pages into a family book with a saffron kanga border. You make the book yourself, on your own device.',
  screens: 'Screen 19, Print templates and preview; marketing "Keep it on paper".',
  motion: 'The platen presses once and the finished book slides out.',
}

export function draw(s) {
  const base =
    s.shadow({ x: -96, y: -40, w: 92, d: 76, r: 8 }) +
    s.box({ x: -96, y: -40, z: 0, w: 92, d: 76, h: 14, r: 8, bevel: 2.5 }, 'deep')
  const post = (x) => s.box({ x, y: -8, z: 14, w: 10, d: 14, h: 96, r: 2 }, 'sand')

  let stack = s.box({ x: -78, y: -24, z: 14, w: 54, d: 46, h: 13, r: 2 }, 'print')
  for (const z of [17, 20.2, 23.4]) {
    stack += group(
      'm-print',
      s.stroke(
        [
          [-77, 22, z],
          [-26, 22, z],
          [-24, 20, z],
          [-24, -22, z],
        ],
        'h',
      ),
    )
  }

  const down = s.shift([0, 0, -18])
  const press = `0%,12%{transform:none}42%,58%{transform:${down}}90%,100%{transform:none}`
  let screw = s.cylinder({ x: -51, y: -1, z: 70, r: 6.5, h: 40 }, 'mist')
  for (let z = 74; z < 108; z += 5) {
    screw += s.stroke(
      circle(-51, -1, 6.5, 14, -0.8, 2.36).map(([x, y], i) => [x, y, z + i * 0.18]),
      'h',
    )
  }
  const platen = s.moving(
    'pb-platen',
    { once: press, loop: press, dur: 2.4, delay: 0.2 },
    screw +
      s.cylinder({ x: -51, y: -1, z: 62, r: 13, h: 8 }, 'deep') +
      s.box({ x: -81, y: -27, z: 50, w: 60, d: 52, h: 12, r: 5, bevel: 2 }, 'saffron'),
  )

  const head =
    s.box({ x: -94, y: -11, z: 110, w: 86, d: 20, h: 16, r: 6, bevel: 2.5 }, 'sand') +
    s.cylinder({ x: -51, y: -1, z: 126, r: 11, h: 11, bevel: 1.5 }, 'deep') +
    s.tube(
      [
        [-86, -1, 132],
        [-16, -1, 132],
      ],
      3.2,
      'mist',
    ) +
    s.sphere([-86, -1, 132], 6.5, 'saffron') +
    s.sphere([-16, -1, 132], 6.5, 'saffron')

  const B = { x: 18, y: -6, w: 66, d: 78 }
  const top = floor(0, 0, 18)
  let book =
    s.box({ ...B, z: 0, h: 4, r: 4 }, 'saffron') +
    s.box({ x: B.x + 3, y: B.y + 2, z: 4, w: B.w - 6, d: B.d - 5, h: 10, r: 2 }, 'print')
  for (const z of [6.5, 9, 11.5]) {
    book += group(
      'm-print',
      s.stroke(
        [
          [B.x + 4, B.y + B.d - 3, z],
          [B.x + B.w - 4, B.y + B.d - 3, z],
          [B.x + B.w - 3, B.y + B.d - 4, z],
          [B.x + B.w - 3, B.y + 3, z],
        ],
        'h',
      ),
    )
  }
  book +=
    s.box({ ...B, z: 14, h: 4, r: 4, bevel: 1 }, 'saffron') +
    s.decal(top, rect(B.x + 11, B.y + 11, B.w - 22, B.d - 22, 3), 'k-paper') +
    s.loop(
      rect(B.x + 11, B.y + 11, B.w - 22, B.d - 22, 3).map(([x, y]) => [x, y, 18]),
      'o',
    )
  for (let x = B.x + 9; x <= B.x + B.w - 8; x += 12) {
    for (const y of [B.y + 5.5, B.y + B.d - 5.5]) book += s.decal(top, diamond(x, y, 6, 6), 'k-ink')
  }
  for (let y = B.y + 15; y <= B.y + B.d - 14; y += 12) {
    for (const x of [B.x + 5.5, B.x + B.w - 5.5]) book += s.decal(top, diamond(x, y, 6, 6), 'k-ink')
  }
  // A kanga's central motif on the cover: diamonds inside diamonds.
  const mid = B.x + B.w / 2
  for (const [w, h, ink] of [
    [32, 40, 'k-ink'],
    [22, 28, 'k-saffron'],
    [9, 11, 'k-ink'],
  ]) {
    book += s.decal(top, diamond(mid, 33, w, h), ink)
  }
  const finished = s.moving(
    'pb-book',
    { from: s.shift([-30, 0, 0]), fade: true, dur: 1.3, delay: 1.9 },
    s.shadow({ x: B.x, y: B.y, w: B.w, d: B.d, r: 5 }),
    book,
  )

  return base + post(-91) + stack + platen + post(-21) + head + finished
}

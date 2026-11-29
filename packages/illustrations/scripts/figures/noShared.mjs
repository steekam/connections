import { circle, rect, wallY } from '../lib/studio.mjs'

export const meta = {
  id: 'no-shared',
  component: 'NoSharedTrees',
  title: 'Waiting radio',
  metaphor:
    'A transistor radio with its aerial up, listening. Nothing has been shared with you yet; when a relative sends their tree, it will come through.',
  screens: 'Connections tab, "Shared with me" and Groups empty states.',
  motion: 'The tuning needle sweeps once and the signal rings appear.',
}

export function draw(s) {
  const feet = [
    [-54, -16],
    [46, -16],
    [-54, 8],
    [46, 8],
  ]
    .map(([x, y]) => s.box({ x, y, w: 9, d: 9, h: 8, r: 2.5 }, 'deep'))
    .join('')
  const body = s.box({ x: -64, y: -22, z: 8, w: 128, d: 44, h: 76, r: 12, bevel: 3 }, 'sand')

  const F = wallY(0, 22, 8)
  let speaker =
    s.plate(F, circle(-28, 38, 27, 40), 'mist', { s1: 4 }) +
    s.loop(
      circle(-28, 38, 22, 40).map(([u, v]) => [u, 26, v + 8]),
      'c',
    )
  for (let row = -3; row <= 3; row++) {
    for (let col = -3; col <= 3; col++) {
      const u = col * 6 + (row % 2) * 3
      const v = row * 5.4
      if (u * u + v * v < 330) speaker += s.decal(F, circle(-28 + u, 38 + v, 1.7, 8), 'k-line', 4)
    }
  }

  let dial = s.plate(F, rect(4, 40, 50, 24, 5), 'paper', { s1: 4 })
  for (let u = 10; u <= 48; u += 4.75) {
    dial += s.rule(
      F,
      [
        [u, 56],
        [u, u % 19 < 10 ? 60.5 : 59],
      ],
      'h',
      4,
    )
  }
  const needle = s.moving(
    'ns-needle',
    { from: s.shift([-26, 0, 0]), dur: 2.2, delay: 0.3 },
    s.plate(F, rect(36, 43, 3.6, 18, 1.5), 'saffron', { s0: 4, s1: 5.5 }),
  )

  const knob = (u) =>
    s.turned(
      [u, 22, 26],
      [
        [0, 9.5],
        [7, 9.5],
      ],
      'deep',
      { axis: [0, 1, 0] },
    ) + s.decal(F, circle(u, 18, 2.4, 10), 'k-saffron', 7)

  const handle = s.tube(
    [
      [-38, 0, 84],
      [-38, 0, 96],
      [-34, 0, 102],
      [-26, 0, 104],
      [26, 0, 104],
      [34, 0, 102],
      [38, 0, 96],
      [38, 0, 84],
    ],
    4,
    'deep',
  )
  const tip = [76, -44, 148]
  const aerial =
    s.cylinder({ x: 52, y: -12, z: 84, r: 5, h: 5 }, 'deep') +
    s.tube([[52, -12, 89], tip], 2, 'mist') +
    s.sphere(tip, 5, 'saffron')

  const facing = {
    o: tip,
    u: [Math.SQRT1_2, -Math.SQRT1_2, 0],
    v: [0, 0, 1],
    a: [Math.SQRT1_2, Math.SQRT1_2, 0],
  }
  const waves = [13, 22, 31]
    .map((r, i) =>
      s.moving(
        `ns-w${i}`,
        { from: 'none', fade: true, dur: 0.7, delay: 1 + i * 0.35 },
        s.rule(facing, circle(0, 0, r, 12, -0.65, 0.65), 'wave') +
          s.rule(facing, circle(0, 0, r, 12, Math.PI - 0.65, Math.PI + 0.65), 'wave'),
      ),
    )
    .join('')

  return (
    s.shadow({ x: -66, y: -24, w: 132, d: 48, r: 12 }) +
    feet +
    body +
    speaker +
    dial +
    needle +
    knob(16) +
    knob(42) +
    handle +
    aerial +
    waves
  )
}

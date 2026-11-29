import { envelope, keyShape } from '../lib/props.mjs'
import { circle, rect, wallY } from '../lib/studio.mjs'

export const meta = {
  id: 'recovery',
  component: 'RecoveryKit',
  title: 'Recovery safe',
  metaphor:
    'A small safe holds the printed recovery page in its envelope. Beside it, five keys hang for trusted relatives and three are saffron: any three of the five can let you back in.',
  screens: 'Screen 3, Recovery kit; screen 21, Account recovery.',
  motion: 'The page lifts out of the envelope, then the keys drop onto their hooks.',
}

const QR = ['11101', '10101', '11011', '00110', '11101']

export function draw(s) {
  const feet = [
    [-66, -36],
    [-2, -36],
    [-66, 20],
    [-2, 20],
  ]
    .map(([x, y]) => s.box({ x, y, z: 0, w: 9, d: 9, h: 8, r: 2 }, 'deep'))
    .join('')
  const safe =
    s.shadow({ x: -70, y: -40, w: 80, d: 70, r: 8 }) +
    feet +
    s.box({ x: -70, y: -40, z: 8, w: 80, d: 70, h: 88, r: 7, bevel: 2 }, 'deep')

  const face = wallY(-30, 30, 0)
  const opening = rect(-31, 17, 62, 70, 4)
  const cavity =
    s.decal(face, opening, 'k-hole') +
    s.loop(
      opening.map(([u, v]) => [-30 + u, 30, v]),
      'o',
    )

  const page = wallY(-28, 31, 0)
  let card =
    s.plate(page, rect(-20, 30, 40, 53, 2.5), 'print', { s1: 2 }) +
    s.decal(page, rect(-20, 72, 40, 11, 2.5), 'k-red', 2) +
    s.rule(
      page,
      [
        [-14, 66],
        [14, 66],
      ],
      'h',
      2,
    )
  QR.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      if (row[i] === '1')
        card += s.decal(page, rect(-9 + i * 3.8, 60 - j * 3.8, 3.4, 3.4), 'k-ink', 2)
    }
  })
  const kit =
    s.moving('rec-card', { from: s.shift([0, 0, -12]), dur: 1.4, delay: 0.2 }, card) +
    envelope(s, [-28, 34, 18], { w: 52, h: 34, depth: 4, material: 'sand' })

  const swing = (105 * Math.PI) / 180
  const u = [Math.cos(swing), Math.sin(swing), 0]
  const D = { o: [-61, 30, 0], u, v: [0, 0, 1], a: [u[1], -u[0], 0] }
  const door =
    s.plate(D, rect(0, 17, 60, 70, 4), 'deep', { s0: -7, s1: 0 }) +
    s.loop(
      rect(7, 24, 46, 56, 3).map(([a, v]) => [-61 + u[0] * a, 30 + u[1] * a, v]),
      'c',
    ) +
    [36, 52, 68].map((v) => s.decal(D, circle(53, v, 3, 12), 'k-saffron')).join('')

  const post = (y) => s.box({ x: 38, y, z: 0, w: 8, d: 8, h: 88, r: 2 }, 'sand')
  const rack =
    s.shadow({ x: 36, y: -50, w: 16, d: 122, r: 6 }) +
    s.box({ x: 36, y: -50, z: 0, w: 14, d: 12, h: 5, r: 3 }, 'deep') +
    post(-48) +
    s.box({ x: 39, y: -44, z: 80, w: 6, d: 110, h: 7, r: 2 }, 'sand')

  const keys = [-28, -8, 12, 32, 52]
    .map((y, i) => {
      const F = { o: [49, y, 66], u: [0, 0, -1], v: [0, 1, 0], a: [1, 0, 0] }
      const lit = i === 0 || i === 2 || i === 3
      return s.moving(
        `rec-k${i}`,
        { from: s.shift([0, 0, 16]), fade: true, delay: 0.8 + i * 0.18, dur: 0.8 },
        s.stroke(
          [
            [43, y, 87],
            [49, y, 85],
            [50, y, 73],
          ],
          'w',
        ) +
          s.plate(F, keyShape(40, 8.5, 5), lit ? 'saffron' : 'print', {
            s0: -1.5,
            s1: 2.5,
            holes: [circle(0, 0, 3.6, 12)],
          }),
      )
    })
    .join('')

  const frontFoot = s.box({ x: 36, y: 62, z: 0, w: 14, d: 12, h: 5, r: 3 }, 'deep')

  return safe + cavity + kit + door + rack + keys + frontFoot + post(64)
}

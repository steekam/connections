import { keyShape } from '../lib/props.mjs'
import { diamond, rect, wallY } from '../lib/studio.mjs'

export const meta = {
  id: 'invite',
  component: 'InviteGate',
  title: 'Homestead gate',
  metaphor:
    'A homestead gate swung open onto its path, with a key offered in front of it. Inviting a relative means opening your own gate and giving them the key.',
  screens: 'Screen 13, Share / invite; screen 14, Accept invite.',
  motion: 'The gate swings open and the key arrives.',
}

const LEAF = 62
const HINGE = [-33.5, 4]

export function draw(s) {
  const post = (x) =>
    s.box({ x: x - 7, y: -7, z: 0, w: 14, d: 14, h: 76, r: 2.5 }, 'sand') +
    s.box({ x: x - 10, y: -10, z: 76, w: 20, d: 20, h: 7, r: 3, bevel: 1.5 }, 'deep') +
    s.sphere([x, 0, 90], 6, 'saffron')

  /** One gate leaf: six pickets under a gentle arch, and two rails, from the hinge along u. */
  const leafOf = (hinge, u) => {
    let a = [u[1], -u[0], 0]
    if (a[0] + a[1] < 0) a = [-a[0], -a[1], 0]
    const F = { o: [hinge[0], hinge[1], 0], u, v: [0, 0, 1], a }
    const pickets = Array.from({ length: 6 }, (_, i) => {
      const x = 2 + i * 10
      const top = 48 + 12 * Math.sin(((i + 0.5) / 6) * Math.PI)
      return s.plate(
        F,
        [
          [x, 7],
          [x + 7, 7],
          [x + 7, top],
          [x + 3.5, top + 5],
          [x, top],
        ],
        'sand',
        { s0: -2, s1: 2 },
      )
    }).join('')
    const rails = [18, 40]
      .map((z) => s.plate(F, rect(0, z, LEAF, 5, 1), 'deep', { s0: 2, s1: 4.5 }))
      .join('')
    return pickets + rails
  }

  const fence = (from, to) =>
    [0.18, 0.55, 0.92]
      .map((t) =>
        s.box({ x: from + (to - from) * t - 3, y: -3, w: 6, d: 6, h: 40, r: 1.5 }, 'sand'),
      )
      .join('') +
    s.box({ x: Math.min(from, to), y: 3, z: 26, w: Math.abs(to - from), d: 3, h: 5, r: 1 }, 'sand')

  const stone = (x, y) => s.box({ x, y, z: 0, w: 26, d: 17, h: 3, r: 7 }, 'sand')

  const ground =
    s.shadow({ x: -86, y: -56, w: 172, d: 130, r: 18 }, -8) +
    s.box({ x: -86, y: -56, z: -8, w: 172, d: 130, h: 8, r: 18, bevel: 2 }, 'mist') +
    stone(-13, -48) +
    stone(-11, -24) +
    stone(-13, 6) +
    stone(-9, 34)

  const radians = (deg) => (deg * Math.PI) / 180
  const open = [Math.cos(radians(82)), Math.sin(radians(82)), 0]

  // CSS matrix that lays the open leaf back into the closed position, about the hinge.
  const screen = (v) => {
    const o = s.at([0, 0, 0])
    const p = s.at(v)
    return [p[0] - o[0], p[1] - o[1]]
  }
  const from = (() => {
    const [ax, ay] = screen(open)
    const [bx, by] = screen([0, 0, 1])
    const [cx, cy] = screen([1, 0, 0])
    const det = ax * by - bx * ay
    const inv = [by / det, -ay / det, -bx / det, ax / det]
    const m = [
      cx * inv[0] + bx * inv[1],
      cy * inv[0] + by * inv[1],
      cx * inv[2] + bx * inv[3],
      cy * inv[2] + by * inv[3],
    ]
    const [hx, hy] = s.at([HINGE[0], HINGE[1], 0])
    const e = hx - (m[0] * hx + m[2] * hy)
    const f = hy - (m[1] * hx + m[3] * hy)
    return `matrix(${[...m, e, f].map((n) => Math.round(n * 1000) / 1000).join(',')})`
  })()

  const swinging = s.moving('inv-leaf', { from, dur: 1.8, delay: 0.4 }, leafOf(HINGE, open))

  const K = wallY(38, 52, 30)
  const tag = wallY(31, 55, 0)
  const key = s.moving(
    'inv-key',
    { from: s.shift([-16, 20, 12]), fade: true, dur: 1.6, delay: 0.9 },
    s.shadow({ x: 26, y: 50, w: 62, d: 9, r: 4 }) +
      s.stroke(
        [
          [31, 53, 19],
          [31, 55, 12],
        ],
        'w',
      ) +
      s.plate(tag, rect(-8, -3, 16, 16, 3), 'print', { s1: 2 }) +
      s.decal(tag, diamond(0, 5, 7, 10), 'k-saffron', 2) +
      s.plate(K, keyShape(52, 14, 7), 'saffron', {
        s1: 6,
        holes: [diamond(0, 0, 11, 15)],
      }),
  )

  return ground + fence(-80, -47) + post(-40) + swinging + post(40) + fence(47, 80) + key
}

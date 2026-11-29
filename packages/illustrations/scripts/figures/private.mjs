import { keyShape } from '../lib/props.mjs'
import { circle, diamond, rect, wallX, wallY } from '../lib/studio.mjs'

export const meta = {
  id: 'private',
  component: 'PrivateBasket',
  title: 'Sealed kiondo',
  metaphor:
    'A kiondo basket with its lid padlocked. The lock and the key carry the same saffron diamond: only the matching key opens the basket, as only people you share with can open your tree.',
  screens: 'Onboarding "Your tree is locked"; Share and Manage access; marketing privacy section.',
  motion: 'The key glides up to the lock and stops.',
}

const radius = (z) => 46 + 28 * (z / 74) - 22 * (z / 74) ** 2
const surface = (deg, z, r = radius(z)) => [
  r * Math.cos((deg * Math.PI) / 180),
  r * Math.sin((deg * Math.PI) / 180),
  z,
]
const front = (z, r) => Array.from({ length: 31 }, (_, i) => surface(-45 + i * 6, z, r))

export function draw(s) {
  const band = (z0, z1, material) => {
    const zm = (z0 + z1) / 2
    return s.turned(
      [0, 0, z0],
      [
        [0, radius(z0), 1],
        [zm - z0, radius(zm), 1],
        [z1 - z0, radius(z1), 1],
      ],
      material,
    )
  }
  const weave = (z0, z1) => {
    let out = ''
    let row = 0
    for (let z = z0 + 2; z + 5 <= z1; z += 7, row++) {
      for (let deg = -32 + (row % 2) * 7; deg <= 122; deg += 14) {
        out += s.stroke([surface(deg, z), surface(deg, z + 4.5)], 'h')
      }
    }
    return out
  }
  const bands = [
    [0, 18, 'sand'],
    [18, 34, 'saffron'],
    [34, 39, 'deep'],
    [39, 62, 'sand'],
    [62, 68, 'leaf'],
    [68, 74, 'sand'],
  ]
  let body = s.roundShadow(0, 0, 54)
  for (const [z0, z1, material] of bands) {
    body += band(z0, z1, material)
    if (material === 'sand' && z1 - z0 > 8) body += weave(z0, z1)
    body += s.stroke(front(z0), 'c')
  }
  for (let deg = -27; deg <= 117; deg += 18) {
    body += `<path class="k-ink" d="${[
      surface(deg, 20),
      surface(deg + 4.5, 26),
      surface(deg, 32),
      surface(deg - 4.5, 26),
    ]
      .map((p, i) => `${i ? 'L' : 'M'}${s.at(p).map((n) => n.toFixed(1))}`)
      .join('')}Z"/>`
  }

  const handle = (deg) =>
    s.tube(
      s.bend(
        surface(deg, 68, radius(68) - 1),
        surface(deg, 56, radius(56) + 22),
        surface(deg, 38, radius(38) - 1),
      ),
      3.2,
      'deep',
    )

  const lid =
    s.cylinder({ x: 0, y: 0, z: 74, r: 55, h: 8, bevel: 1.5 }, 'sand') +
    s.turned(
      [0, 0, 82],
      [
        [0, 48, 1],
        [7, 40, 1],
        [12, 26, 1],
        [14, 8],
      ],
      'sand',
    ) +
    s.loop(
      circle(0, 0, 36, 44).map(([x, y]) => [x, y, 90]),
      'h',
    ) +
    s.loop(
      circle(0, 0, 21, 32).map(([x, y]) => [x, y, 94.5]),
      'h',
    ) +
    s.cylinder({ x: 0, y: 0, z: 96, r: 6, h: 4 }, 'deep') +
    s.sphere([0, 0, 106], 8, 'saffron')

  const hasp = s.plate(wallY(0, 53, 0), rect(-8, 54, 16, 28, 3), 'deep', { s1: 5 })

  const F = wallY(0, 60, 0)
  const shackle = s.tube(
    [
      [-10, 66, 46],
      [-10, 66, 55],
      [-7, 66, 62],
      [0, 66, 65],
      [7, 66, 62],
      [10, 66, 55],
      [10, 66, 46],
    ],
    3,
    'mist',
  )
  const lock =
    s.plate(F, rect(-19, 18, 38, 32, 9), 'deep', { s1: 12 }) +
    s.decal(F, diamond(0, 34, 22, 25), 'k-saffron', 12) +
    s.decal(F, circle(0, 36, 3.6, 14), 'k-ink', 12) +
    s.decal(
      F,
      [
        [-2, 35],
        [2, 35],
        [3.4, 27],
        [-3.4, 27],
      ],
      'k-ink',
      12,
    )

  const K = wallX(0, 124, 34)
  const key = s.moving(
    'prv-key',
    { from: s.shift([0, 28, 0]), dur: 1.8, delay: 0.3 },
    s.plate(K, keyShape(52, 15, 7), 'saffron', { s0: -3, s1: 3, holes: [diamond(0, 0, 12, 16)] }),
  )

  return body + handle(135) + handle(-45) + lid + hasp + shackle + lock + key
}

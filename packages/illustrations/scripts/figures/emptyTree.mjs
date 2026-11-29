import { leaf } from '../lib/props.mjs'
import { circle } from '../lib/studio.mjs'

export const meta = {
  id: 'empty-tree',
  component: 'EmptyTree',
  title: 'Seedling on a stool',
  metaphor:
    'A seedling in a clay pot on a three-legged family stool. The tree has not grown yet, but it has a seat of honour: add the first person.',
  screens: 'Screen 4, Home with no tree; screen 5, Tree view empty state.',
  motion: 'The stem rises and the two leaves open.',
}

const leg = (deg) => {
  const c = Math.cos((deg * Math.PI) / 180)
  const n = Math.sin((deg * Math.PI) / 180)
  return [
    [c * 30, n * 30, 44],
    [c * 38, n * 38, 22],
    [c * 48, n * 48, 5],
  ]
}

export function draw(s) {
  const legs = [250, 130, 10].map((deg) => s.tube(leg(deg), 7, 'sand')).join('')
  const seat =
    s.cylinder({ x: 0, y: 0, z: 42, r: 46, h: 5 }, 'deep') +
    s.cylinder({ x: 0, y: 0, z: 47, r: 54, h: 12, bevel: 2.5 }, 'sand')
  let beads = ''
  for (let deg = -35, i = 0; deg <= 125; deg += 11.4, i++) {
    const a = (deg * Math.PI) / 180
    beads += s.decal(
      {
        o: [54 * Math.cos(a), 54 * Math.sin(a), 53],
        u: [-Math.sin(a), Math.cos(a), 0],
        v: [0, 0, 1],
        a: [Math.cos(a), Math.sin(a), 0],
      },
      circle(0, 0, 2.7, 10),
      ['k-ink', 'k-saffron', 'k-leaf'][i % 3],
    )
  }

  const pot =
    s.turned(
      [0, 0, 59],
      [
        [0, 19, 1],
        [9, 26, 1],
        [20, 29, 1],
        [28, 27],
      ],
      'saffron',
    ) +
    s.cylinder({ x: 0, y: 0, z: 87, r: 31, h: 8, bevel: 1.5 }, 'saffron') +
    s.decal(
      { o: [0, 0, 95], u: [1, 0, 0], v: [0, 1, 0], a: [0, 0, 1] },
      circle(0, 0, 25, 36),
      'k-hole',
    ) +
    s.loop(
      circle(0, 0, 25, 36).map(([x, y]) => [x, y, 95]),
      'o',
    )

  const tip = [0, 0, 134]
  const stem = s.moving(
    'et-stem',
    { from: 'scale(.35)', origin: s.px([0, 0, 95]), dur: 1.3, delay: 0.2 },
    s.tube(s.bend([0, 0, 95], [5, -5, 114], tip), 3.2, 'leaf'),
  )
  const open = (id, toward, length, width, delay) =>
    s.moving(
      id,
      { from: 'scale(.15)', origin: s.px(tip), fade: true, dur: 1.2, delay },
      leaf(s, tip, toward, length, width),
    )

  return (
    s.roundShadow(0, 0, 56) +
    legs +
    seat +
    beads +
    pot +
    stem +
    open('et-a', [-1, 1, 0.55], 46, 26, 0.8) +
    open('et-b', [1, -1, 0.7], 40, 23, 1) +
    open('et-c', [-0.2, -0.4, 1], 18, 10, 1.3)
  )
}

import { leaf } from '../lib/props.mjs'

export const meta = {
  id: 'error',
  component: 'SomethingWentWrong',
  title: 'Propped branch',
  metaphor:
    'A branch that cracked is bound with a strip of kanga and its forked prop is being set back underneath. Something slipped; it is being put right, and the tree is fine.',
  screens: 'Error states: save or sync failed, print failed, broken invite link.',
  motion: 'The prop swings back under the branch and the branch lifts.',
}

export function draw(s) {
  const diag = (t, z) => [-t, t, z]
  const mound =
    s.roundShadow(0, 0, 76, -8) +
    s.cylinder({ x: 0, y: 0, z: -8, r: 76, h: 8, bevel: 2 }, 'mist') +
    s.turned(
      diag(46, 0),
      [
        [0, 30, 1],
        [6, 24, 1],
        [10, 13, 1],
        [11, 6],
      ],
      'sand',
    )

  const trunk =
    s.turned(
      diag(46, 8),
      [
        [0, 15, 1],
        [14, 9.5, 1],
        [60, 8, 1],
        [96, 6],
      ],
      'sand',
    ) +
    s.tube(s.bend(diag(46, 98), diag(54, 118), diag(46, 134)), 3.4, 'sand') +
    leaf(s, diag(46, 132), [-1, 1, 0.3], 30, 18) +
    leaf(s, diag(46, 134), [1, -1, 0.7], 32, 19) +
    leaf(s, diag(46, 134), [-0.3, -0.5, 1], 22, 13) +
    leaf(s, diag(48, 104), [-1, 0.8, 0.4], 26, 15)

  const along = (t) => {
    const a = diag(44, 66)
    const b = diag(4, 90)
    const c = diag(-70, 86)
    const mix = (p, q) => p.map((v, i) => v + (q[i] - v) * t)
    return mix(mix(a, b), mix(b, c))
  }
  const run = (from, to, r, material) =>
    s.tube(
      Array.from({ length: 9 }, (_, i) => along(from + ((to - from) * i) / 8)),
      r,
      material,
    )
  const wrap = [
    [0.36, 0.41, 'red'],
    [0.41, 0.45, 'saffron'],
    [0.45, 0.5, 'red'],
  ]
    .map(([a, b, material]) => run(a, b, 9.2, material))
    .join('')
  const knot = along(0.43)
  const tails =
    leaf(s, [knot[0], knot[1], knot[2] - 8], [-0.5, 0.2, -0.8], 20, 8, 'red') +
    leaf(s, [knot[0], knot[1], knot[2] - 8], [0.4, -0.2, -0.9], 17, 7, 'saffron')

  const branch = s.moving(
    'err-branch',
    { from: 'rotate(5deg)', origin: s.px(along(0)), dur: 1.6, delay: 0.5 },
    run(0, 1, 6.5, 'sand') +
      leaf(s, along(1), [1, -1, 0.35], 30, 18) +
      leaf(s, along(0.88), [-0.5, 0.2, 1], 24, 14) +
      wrap +
      tails,
  )

  const foot = diag(-30, 2)
  const crotch = diag(-30, 66)
  const prop = s.moving(
    'err-prop',
    { from: 'rotate(17deg)', origin: s.px(foot), dur: 1.6, delay: 0.5 },
    s.tube([foot, crotch], 4.8, 'deep') +
      s.tube(s.bend(crotch, diag(-19, 70), diag(-17, 86)), 3.6, 'deep') +
      s.tube(s.bend(crotch, diag(-41, 70), diag(-43, 86)), 3.6, 'deep'),
  )

  return mound + trunk + prop + branch
}

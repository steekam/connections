import { portrait, leaf } from '../lib/props.mjs'

export const meta = {
  id: 'welcome',
  component: 'WelcomeTree',
  title: 'Family tree',
  metaphor:
    'A wooden family tree on a two-tier stand. Each branch forks and carries a framed portrait, so the family is something you build and keep, not a diagram. The saffron frame is you.',
  screens: 'Screen 1, Welcome and onboarding. Marketing "how it works".',
  motion: 'Portraits settle onto their branches, one generation at a time.',
}

export function draw(s) {
  const diag = (t, z) => [-t, t, z]
  const base =
    s.roundShadow(0, 0, 64, -10) +
    s.cylinder({ x: 0, y: 0, z: -10, r: 64, h: 10, bevel: 2 }, 'mist') +
    s.cylinder({ x: 0, y: 0, z: 0, r: 46, h: 9, bevel: 1.5 }, 'sand') +
    s.cylinder({ x: 0, y: 0, z: 9, r: 18, h: 3 }, 'deep')

  const trunk = s.turned(
    [0, 0, 12],
    [
      [0, 13, 1],
      [8, 8.5, 1],
      [22, 6.5, 1],
      [46, 6],
    ],
    'sand',
  )
  const limb = (a, b, c, r) => s.tube(s.bend(a, b, c), r, 'sand')
  const branches =
    limb([0, 0, 56], [0, 0, 92], [0, 0, 130], 4.5) +
    limb([0, 0, 58], diag(8, 88), diag(42, 92), 4.5) +
    limb([0, 0, 58], diag(-8, 88), diag(-42, 92), 4.5) +
    limb(diag(42, 92), diag(70, 94), diag(80, 108), 3.4) +
    limb(diag(40, 91), diag(40, 108), diag(40, 124), 3.4) +
    limb(diag(-42, 92), diag(-70, 94), diag(-80, 108), 3.4) +
    limb(diag(-40, 91), diag(-40, 108), diag(-40, 124), 3.4) +
    s.sphere([0, 0, 58], 8, 'deep') +
    s.sphere(diag(41, 92), 5.5, 'deep') +
    s.sphere(diag(-41, 92), 5.5, 'deep')

  const leaves =
    leaf(s, [0, 0, 86], [-1, 1, 0.5], 20, 11) +
    leaf(s, [0, 0, 104], [1, -1, 0.5], 18, 10) +
    leaf(s, diag(62, 96), [-0.5, 0.5, -0.75], 19, 11) +
    leaf(s, diag(-62, 96), [0.5, -0.5, -0.75], 19, 11) +
    leaf(s, [0, 0, 30], [1, -0.7, 0.4], 18, 10)

  const hung = [
    [diag(0, 130), 0.15, 'saffron'],
    [diag(40, 122), 0.55, 'deep'],
    [diag(-40, 122), 0.7, 'deep'],
    [diag(82, 106), 1.05, 'deep'],
    [diag(-82, 106), 1.2, 'deep'],
  ]
  const portraits = hung
    .map(([[x, y, z], delay, frame], i) =>
      s.moving(
        `wel-p${i}`,
        { from: s.shift([0, 0, -14]), fade: true, delay, dur: 0.9 },
        portrait(s, [x, y - 3.5, z], { w: 40, h: 46, frame }),
      ),
    )
    .join('')

  return base + trunk + branches + leaves + portraits
}

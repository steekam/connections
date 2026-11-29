import { leaf } from '../lib/props.mjs'
import { capsule, circle, rect, wallY } from '../lib/studio.mjs'

export const meta = {
  id: 'no-results',
  component: 'NoResults',
  title: 'Magnifier on empty branches',
  metaphor:
    'A magnifying glass passes over branches whose picture frames are empty: you looked, and nobody by that name is hanging there yet.',
  screens: 'Screen 12, Search with no results; screen 17, "No connection found".',
  motion: 'The glass travels across the branches and rests.',
}

export function draw(s) {
  const diag = (t, z) => [-t - 14, t - 14, z]
  const base =
    s.roundShadow(0, 0, 64, -10) +
    s.cylinder({ x: 0, y: 0, z: -10, r: 64, h: 10, bevel: 2 }, 'mist') +
    s.cylinder({ x: -14, y: -14, z: 0, r: 17, h: 7, bevel: 1.5 }, 'deep')
  const limb = (a, b, c, r) => s.tube(s.bend(a, b, c), r, 'sand')
  const tree =
    limb(diag(0, 7), diag(4, 36), diag(0, 62), 6.5) +
    limb(diag(0, 60), diag(8, 96), diag(52, 112), 4.2) +
    limb(diag(0, 60), diag(-12, 90), diag(-52, 100), 4.2) +
    limb(diag(0, 60), diag(-4, 100), diag(6, 142), 4) +
    limb(diag(32, 103), diag(62, 90), diag(90, 94), 2.6) +
    limb(diag(-30, 94), diag(-40, 114), diag(-48, 128), 2.6) +
    s.sphere(diag(0, 62), 7, 'deep') +
    leaf(s, diag(6, 142), [-0.8, 0.8, 0.4], 17, 10) +
    leaf(s, diag(-48, 128), [1, -0.6, 0.5], 16, 9)

  const empty = ([x, y, z]) =>
    s.stroke(
      [
        [x, y, z],
        [x, y, z - 8],
      ],
      'w',
    ) +
    s.plate(wallY(x, y - 2, z - 42), rect(-15, 0, 30, 34, 5), 'paper', {
      s1: 5,
      holes: [rect(-10, 5, 20, 24, 3)],
    })

  const frames = empty(diag(50, 112)) + empty(diag(-52, 100)) + empty(diag(90, 94))

  const L = wallY(20, 34, 0)
  const glass = [8, 78]
  const [cu, cv] = glass
  const handleFrom = [cu + 28, cv - 28]
  const magnifier = s.moving(
    'nr-glass',
    { from: s.shift([-46, 20, 14]), dur: 2.4, delay: 0.2 },
    s.decal(L, circle(cu, cv, 32, 44), 'k-glass', 5) +
      s.rule(L, circle(cu, cv, 24, 14, 1.9, 2.9), 'k-shine', 5) +
      s.plate(L, capsule(handleFrom, [cu + 56, cv - 58], 13), 'deep', { s0: 1, s1: 9 }) +
      s.plate(L, capsule(handleFrom, [cu + 35, cv - 36], 17), 'mist', { s1: 10 }) +
      s.plate(L, circle(cu, cv, 40, 48), 'saffron', { s1: 10, holes: [circle(cu, cv, 31, 44)] }),
  )

  return base + tree + frames + magnifier
}

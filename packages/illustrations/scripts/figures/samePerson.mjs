import { silhouette } from '../lib/props.mjs'
import { circle, rect, wallY } from '../lib/studio.mjs'

export const meta = {
  id: 'same-person',
  component: 'SamePerson',
  title: 'Two halves and a seal',
  metaphor:
    'Two portraits cut as puzzle pieces, one from each family, slide together and are sealed. Proposed shows them still apart; approved shows them joined under a green seal.',
  screens: 'Screen 18, Same-person review (proposed); screen 18a, Approve a link (approved).',
  motion: 'The pieces slide together, then the seal lands.',
}

// The knob at mid height: it sticks out of the left piece and is cut from the right one.
const KNOB = [[0, 55], [5, 56], ...circle(14, 61, 12, 18, -2.35, 2.35), [5, 66], [0, 67]]

const LEFT = [
  [-66, 10],
  [0, 10],
  ...KNOB,
  [0, 110],
  [-66, 110],
  [-72, 108],
  [-74, 102],
  [-74, 18],
  [-72, 12],
]
const RIGHT = [
  [0, 10],
  [66, 10],
  [72, 12],
  [74, 18],
  [74, 102],
  [72, 108],
  [66, 110],
  [0, 110],
  ...[...KNOB].reverse(),
]

export function draw(s) {
  const base =
    s.shadow({ x: -104, y: -30, w: 208, d: 60, r: 12 }, -4) +
    s.box({ x: -104, y: -30, z: -4, w: 208, d: 60, h: 14, r: 12, bevel: 2.5 }, 'mist') +
    s.stroke(
      [
        [-96, 14, 10],
        [96, 14, 10],
      ],
      'h',
    )

  const F = wallY(0, -10, 0)
  const window_ = (u, material) => {
    const w = rect(u, 22, 42, 74, 5)
    return (
      s.decal(F, w, 'k-paper', 14) +
      silhouette(s, F, { u: u + 21, v: 32, w: 38, h: 54, front: 14 }) +
      s.loop(
        w.map(([a, v]) => [a, 4, v]),
        'o',
      ) +
      s.decal(F, rect(u + 8, 100, 26, 4, 2), material, 14)
    )
  }

  const halves = { l: [LEFT, 'saffron', -62, 'k-ink'], r: [RIGHT, 'leaf', 30, 'k-paper'] }
  const motion = {
    l: { from: s.shift([-22, 0, 0]), dur: 1.4, delay: 0.2 },
    r: { from: s.shift([22, 0, 0]), dur: 1.4, delay: 0.2 },
  }
  const part = (side, options, extra, record) => {
    const [outline, material] = halves[side]
    return s.moving(
      `sp-${side}`,
      record ? motion[side] : null,
      s.plate(F, outline, material, { s1: 14, ...options }),
      extra,
    )
  }
  const pieces =
    part('l', { cap: false }, '', true) +
    part('r', { cap: false }, '', true) +
    part('l', { sides: false }, window_(halves.l[2], halves.l[3])) +
    part('r', { sides: false }, window_(halves.r[2], halves.r[3]))

  const S = wallY(0, 4, 0)
  const scallop = Array.from({ length: 96 }, (_, i) => {
    const a = (i / 96) * Math.PI * 2
    const r = 20 + 1.8 * Math.cos(a * 16)
    return [r * Math.cos(a), 30 + r * Math.sin(a)]
  })
  const seal = s.moving(
    'sp-seal',
    { from: s.shift([0, 18, 18]), fade: true, dur: 0.8, delay: 1.5 },
    s.plate(S, scallop, 'leaf', { s0: 1, s1: 9 }) +
      s.rule(S, [...circle(0, 30, 14.5, 36), [14.5, 30]], 'h', 9) +
      s.decal(
        S,
        [
          [-10, 31],
          [-6, 35],
          [-2.5, 31.5],
          [7, 41],
          [11, 37],
          [-2.5, 23],
        ],
        'k-paper',
        9,
      ),
  )

  return base + pieces + `<g class="st-approved">${seal}</g>`
}

/** Extra rules for the "proposed" state: pieces rest apart and no seal. */
export function css(s) {
  const scope = '.tw-il[data-name=same-person][data-state=proposed]'
  return [
    `${scope} .st-approved{display:none}`,
    `${scope} .a-sp-l{animation:none;transform:${s.shift([-12, 0, 0])}}`,
    `${scope} .a-sp-r{animation:none;transform:${s.shift([12, 0, 0])}}`,
  ].join('\n')
}

export const states = ['approved', 'proposed']

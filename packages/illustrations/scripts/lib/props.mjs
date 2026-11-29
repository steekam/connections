// Objects that appear in more than one figure.
import { circle, group, rect, wallY } from './studio.mjs'

/** A head and shoulders: no face, so it stands for anyone. */
export function silhouette(s, F, { u = 0, v, w, h, front = 0 }) {
  const shoulders = circle(0, 0, 1, 16, 0, Math.PI).map(([x, y]) => [
    u + x * w * 0.36,
    v + y * h * 0.3,
  ])
  return (
    s.decal(F, shoulders, 'k-soft', front) +
    s.decal(F, circle(u, v + h * 0.52, Math.min(w, h) * 0.19, 20), 'k-soft', front)
  )
}

/** A standing framed portrait; `at` is the bottom centre of its back face. */
export function portrait(s, [x, y, z], { w = 40, h = 46, depth = 7, frame = 'deep' } = {}) {
  const F = wallY(x, y, z)
  const inset = 4.5
  const window_ = rect(-w / 2 + inset, inset, w - inset * 2, h - inset * 2, 3)
  return (
    s.plate(F, rect(-w / 2, 0, w, h, 7), frame, { s1: depth }) +
    s.decal(F, window_, 'k-paper', depth) +
    silhouette(s, F, { v: inset, w: w - inset * 2, h: h - inset * 2, front: depth }) +
    s.loop(
      window_.map(([u, v]) => [x + u, y + depth, z + v]),
      'o',
    )
  )
}

/** A key lying along the plane's u axis, bow at the origin. */
export function keyShape(length, bow, shaft = 7) {
  const a = Math.asin(shaft / 2 / bow)
  const y = -shaft / 2
  const L = length
  return [
    ...circle(0, 0, bow, 22, a, Math.PI * 2 - a),
    [L - 19, y],
    [L - 19, y - 7],
    [L - 13, y - 7],
    [L - 13, y - 3.5],
    [L - 9, y - 3.5],
    [L - 9, y - 9],
    [L - 3, y - 9],
    [L - 3, y],
    [L, y + 1.5],
    [L, -y - 1.5],
    [L - 2, -y],
  ]
}

/** An almond leaf lying along u, stem end at the origin. */
export function leafShape(length, width, steps = 9) {
  const side = (sign) =>
    Array.from({ length: steps - 1 }, (_, i) => {
      const t = (i + 1) / steps
      return [length * t, sign * (width / 2) * Math.sin(Math.PI * Math.pow(t, 0.8))]
    })
  return [[0, 0], ...side(-1), [length, 0], ...side(1).reverse()]
}

const unit = (v) => {
  const l = Math.hypot(...v) || 1
  return v.map((x) => x / l)
}

/** A flat leaf growing from `origin` toward `toward`, seen from above, with its midrib. */
export function leaf(s, origin, toward, length, width, material = 'leaf') {
  const u = unit(toward)
  const v = unit([-u[1], u[0], 0])
  const F = { o: origin, u, v, a: unit([-u[0] * u[2], -u[1] * u[2], u[0] * u[0] + u[1] * u[1]]) }
  return (
    s.plate(F, leafShape(length, width), material, { s1: 1.6 }) +
    s.rule(
      F,
      [
        [1, 0],
        [length * 0.72, 0],
      ],
      'h',
      1.6,
    )
  )
}

/** An envelope standing in a plane that faces the viewer's left. */
export function envelope(s, [x, y, z], { w = 34, h = 22, depth = 4, material = 'print' } = {}) {
  const F = wallY(x, y, z)
  return group(
    `m-${material}`,
    s.plate(F, rect(-w / 2, 0, w, h, 2), material, { s1: depth }),
    s.rule(
      F,
      [
        [-w / 2 + 1, h - 1],
        [0, h * 0.45],
        [w / 2 - 1, h - 1],
      ],
      'o',
      depth,
    ),
  )
}

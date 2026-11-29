// The one camera and the drawing helpers every figure shares, on top of the vendored Anatomy kit.
// World units are about 1 SVG user unit. x runs right-down, y left-down, z up.
import * as K from '../../vendor/anatomy/iso-kit.mjs'
import * as G from '../../vendor/anatomy/lathe.mjs'
import { tubePieces } from '../../vendor/anatomy/tube.mjs'

export const VIEW = { width: 288, height: 240 }

// Same azimuth, elevation and scale for the whole set. cameraOf() multiplies scale by sqrt(1.6),
// so this scale makes one world unit one SVG unit.
const CAMERA = { azimuth: 45, elevation: 30, scale: 1 / Math.sqrt(1.6) }

const num = (value) => Math.round(value * 10) / 10
const path = (cls, d, extra = '') => (d ? `<path class="${cls}" d="${d}"${extra}/>` : '')

export const group = (cls, ...content) => `<g class="${cls}">${content.join('')}</g>`

/* ---------- 2D shapes, used as outlines on any plane ---------- */

export function circle(cx, cy, r, steps = 28, from = 0, to = Math.PI * 2) {
  const closed = Math.abs(to - from - Math.PI * 2) < 1e-6
  return Array.from({ length: closed ? steps : steps + 1 }, (_, i) => {
    const a = from + ((to - from) * i) / steps
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)]
  })
}

export function rect(x, y, w, h, r = 0, steps = 5) {
  if (!r) {
    return [
      [x, y],
      [x + w, y],
      [x + w, y + h],
      [x, y + h],
    ]
  }
  return K.roundedPlan({ x, y, w, d: h, r }, steps)
}

export const diamond = (cx, cy, w, h) => [
  [cx, cy - h / 2],
  [cx + w / 2, cy],
  [cx, cy + h / 2],
  [cx - w / 2, cy],
]

/** A bar with round ends from one point to another. */
export function capsule(from, to, width, steps = 8) {
  const a = Math.atan2(to[1] - from[1], to[0] - from[0])
  const r = width / 2
  return [
    ...circle(to[0], to[1], r, steps, a - Math.PI / 2, a + Math.PI / 2),
    ...circle(from[0], from[1], r, steps, a + Math.PI / 2, a + (Math.PI * 3) / 2),
  ]
}

/* ---------- planes ---------- */

/** Upright plane facing +y (the left face). u = x, v = up. */
export const wallY = (x, y, z) => ({ o: [x, y, z], u: [1, 0, 0], v: [0, 0, 1], a: [0, 1, 0] })
/** Upright plane facing +x (the right face). u = -y (screen right), v = up. */
export const wallX = (x, y, z) => ({ o: [x, y, z], u: [0, -1, 0], v: [0, 0, 1], a: [1, 0, 0] })
/** Flat plane. u = x, v = y. */
export const floor = (x, y, z) => ({ o: [x, y, z], u: [1, 0, 0], v: [0, 1, 0], a: [0, 0, 1] })

export const on = (F, [u, v], s = 0) => [
  F.o[0] + F.u[0] * u + F.v[0] * v + F.a[0] * s,
  F.o[1] + F.u[1] * u + F.v[1] * v + F.a[1] * s,
  F.o[2] + F.u[2] * u + F.v[2] * v + F.a[2] * s,
]

const area = (ring) =>
  ring.reduce((sum, [x, y], i) => {
    const [x1, y1] = ring[(i + 1) % ring.length]
    return sum + x * y1 - x1 * y
  }, 0) / 2

const wind = (ring, counter) => (area(ring) > 0 === counter ? ring : [...ring].reverse())

function isConvex(ring) {
  let sign = 0
  for (let i = 0; i < ring.length; i++) {
    const [ax, ay] = ring[i]
    const [bx, by] = ring[(i + 1) % ring.length]
    const [cx, cy] = ring[(i + 2) % ring.length]
    const turn = (bx - ax) * (cy - by) - (by - ay) * (cx - bx)
    if (Math.abs(turn) < 1e-6) continue
    if (sign && Math.sign(turn) !== sign) return false
    sign = Math.sign(turn)
  }
  return true
}

const toneClass = (band) => (band >= 4 ? 't' : `s${band}`)

export function studio(origin = [0, 0]) {
  const P = { ...CAMERA, origin }
  const view = G.viewOf(P)
  const light = G.lightOf(P)
  const at = (point) => K.iso(point, P)
  const line = (points, closed = false) => K.pathOf(points.map(at), closed)
  const motions = []

  /** Renders the kit's {fill, shades, top, crease, outline} as one solid. */
  function solid(paths, material, { crease = true, edge = true } = {}) {
    return group(
      `m-${material}`,
      path('f', paths.fill),
      ...paths.shades.map((d, shade) => path(`s${shade}`, d)),
      path('t', paths.top),
      crease ? path('c', paths.crease) : '',
      crease ? path('c', paths.bevel) : '',
      edge ? path('o', paths.outline) : '',
    )
  }

  const box = ({ x, y, z = 0, w, d, h, r = 4, bevel = 0 }, material, options) =>
    solid(K.slabOf({ x, y, w, d, r }, z, h, P, 6, bevel), material, options)

  const cylinder = ({ x, y, z = 0, r, h, bevel = 0 }, material, options) =>
    solid(K.cylinder(x, y, r, z, h, P, 40, bevel), material, options)

  /** A turned part: profile is [[along, radius, smooth?]] along the axis from origin. */
  const turned = (origin_, profile, material, { axis = [0, 0, 1], ...options } = {}) =>
    solid(G.solidOf(profile, G.frameAlong(origin_, axis), P), material, options)

  const sphere = (centre, r, material) => solid(G.sphereOf(centre, r, P, { steps: 28 }), material)

  /** A flat part of any outline (holes allowed), extruded along the plane's normal from s0 to s1. */
  function plate(
    F,
    outer,
    material,
    { s0 = 0, s1 = 6, holes = [], sides = true, cap = true } = {},
  ) {
    const rings = [wind(outer, true), ...holes.map((hole) => wind(hole, false))]
    const frontAt = G.dot3(F.a, view) >= 0 ? s1 : s0
    const backAt = frontAt === s1 ? s0 : s1
    const capNormal = frontAt === s1 ? F.a : G.mul3(F.a, -1)
    const quads = []
    for (const ring of rings) {
      const n = ring.length
      const normals = ring.map(([x0, y0], j) => {
        const [x1, y1] = ring[(j + 1) % n]
        return G.unit3(G.add3(G.mul3(F.u, y1 - y0), G.mul3(F.v, -(x1 - x0))))
      })
      const seen = normals.map((normal) => G.dot3(normal, view) > 1e-4)
      const sharp = ring.map((_, j) => G.dot3(normals[j], normals[(j - 1 + n) % n]) < Math.cos(0.4))
      for (let j = 0; j < n; j++) {
        if (!seen[j]) continue
        const k = (j + 1) % n
        const front = [on(F, ring[j], frontAt), on(F, ring[k], frontAt)]
        const back = [on(F, ring[j], backAt), on(F, ring[k], backAt)]
        let edges = line(back)
        if (!seen[(j - 1 + n) % n] || sharp[j]) edges += line([front[0], back[0]])
        if (!seen[k] || sharp[k]) edges += line([front[1], back[1]])
        quads.push({
          tone: toneClass(G.bandOf(G.dot3(normals[j], light))),
          fill: line([front[0], front[1], back[1], back[0]], true),
          edges,
          depth: (K.depthOf(front[0], P) + K.depthOf(back[1], P)) / 2,
        })
      }
    }
    quads.sort((a, b) => a.depth - b.depth)
    let body = ''
    if (sides && s1 !== s0) {
      if (!holes.length && isConvex(rings[0])) {
        const tones = new Map()
        for (const quad of quads) tones.set(quad.tone, (tones.get(quad.tone) ?? '') + quad.fill)
        body = [...tones].map(([tone, d]) => path(tone, d)).join('')
        body += path('o', quads.map((quad) => quad.edges).join(''))
      } else {
        body = quads.map((quad) => path(quad.tone, quad.fill) + path('o', quad.edges)).join('')
      }
    }
    let face = ''
    if (cap) {
      const d = rings
        .map((ring) =>
          line(
            ring.map((p) => on(F, p, frontAt)),
            true,
          ),
        )
        .join('')
      const rule = holes.length ? ' fill-rule="evenodd"' : ''
      face = path(toneClass(G.bandOf(G.dot3(capNormal, light))), d, rule) + path('o', d)
    }
    return group(`m-${material}`, body, face)
  }

  /** A flat shape painted on a plane. */
  const decal = (F, ring, cls, s = 0) =>
    path(
      cls,
      line(
        ring.map((p) => on(F, p, s)),
        true,
      ),
    )

  /** Open polyline on a plane. */
  const rule = (F, points, cls = 'h', s = 0) => path(cls, line(points.map((p) => on(F, p, s))))

  const stroke = (points, cls = 'h') => path(cls, line(points))

  const loop = (points, cls = 'h') => path(cls, line(points, true))

  /** A round bar through 3D points. */
  function tube(points, radius, material) {
    const pieces = tubePieces(points, radius, P, { maxLength: 4000, spacing: 3 })
    return group(
      `m-${material}`,
      ...pieces.map(
        (piece) =>
          path('s2', piece.body) +
          (piece.wide ? path('t', piece.shine) + path('s0', piece.shade) : '') +
          path('o', piece.edges),
      ),
    )
  }

  /** Quadratic curve through 3D control points, sampled for tube(). */
  const bend = (a, b, c, steps = 14) =>
    Array.from({ length: steps + 1 }, (_, i) => {
      const t = i / steps
      return G.lerp3(G.lerp3(a, b, t), G.lerp3(b, c, t), t)
    })

  const shadow = (plan, z = 0) =>
    group(
      'shadow',
      path(
        'sh',
        K.slabOf(
          { x: plan.x - 7, y: plan.y - 7, w: plan.w + 14, d: plan.d + 14, r: plan.r + 7 },
          z,
          0,
          P,
        ).top,
      ),
      path('sh', K.slabOf(plan, z, 0, P).top),
    )

  const roundShadow = (x, y, r, z = 0) => shadow({ x: x - r, y: y - r, w: r * 2, d: r * 2, r }, z)

  /** Screen offset of a world vector, as a CSS translate. */
  const shift = (vector) => {
    const [x, y] = K.axisVector(P, vector)
    return `translate(${num(x)}px,${num(y)}px)`
  }

  const px = (point) => {
    const [x, y] = at(point)
    return `${num(x)}px ${num(y)}px`
  }

  /**
   * Wraps parts that move. The drawing itself is the final frame; the animation starts at `from`
   * and ends on the drawing, so "motion off" always shows the finished picture.
   */
  function moving(id, motion, ...content) {
    if (motion) motions.push({ id, ...motion })
    return group(`a-${id}`, ...content)
  }

  return {
    P,
    at,
    solid,
    box,
    cylinder,
    turned,
    sphere,
    plate,
    decal,
    rule,
    stroke,
    loop,
    tube,
    bend,
    shadow,
    roundShadow,
    shift,
    px,
    moving,
    motions,
  }
}

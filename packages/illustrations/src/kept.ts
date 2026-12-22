/**
 * The family on its thread, and the same family wrapped in cloth and tied: what relatives see,
 * and what the Tawi team holds. Paths only, so the app and the site can draw it the same way.
 */
export const KEPT_VIEW_BOX = '0 0 320 150'

const OCHRE = 'var(--pd-ochre)'
const MADDER = 'var(--pd-madder)'
const PALE = 'var(--pd-pale)'
/** Outlines in the text colour, so the shapes stand out on light and dark grounds. */
const EDGE = 'var(--color-text)'

type Path = {
  d: string
  fill: string
  stroke?: string
  'stroke-width'?: number
  'stroke-linecap'?: 'round'
  'stroke-linejoin'?: 'round'
}

const round = { 'stroke-linecap': 'round', 'stroke-linejoin': 'round' } as const

const circle = (x: number, y: number, r: number) =>
  `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`

const diamond = (x: number, y: number, r: number) =>
  `M${x} ${y - r}l${r} ${r} ${-r} ${r} ${-r} ${-r}z`

const card = (x: number, y: number): Path => ({
  d: `M${x + 4} ${y}h12a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4h-12a4 4 0 0 1-4-4v-8a4 4 0 0 1 4-4z`,
  fill: 'var(--color-surface)',
  stroke: EDGE,
  'stroke-width': 1.5,
})

export const KEPT_PATHS: readonly Path[] = [
  // One thread through three generations, and on to the bundle.
  {
    d: 'M74 14C74 30 34 26 34 46H112C134 46 134 82 112 82H34C12 82 12 118 34 118H112C170 118 168 84 206 84',
    fill: 'none',
    stroke: OCHRE,
    'stroke-width': 3,
    ...round,
  },
  { d: circle(74, 13, 6), fill: OCHRE },
  card(42, 38),
  card(84, 38),
  card(24, 74),
  card(63, 74),
  card(102, 74),
  card(30, 110),
  card(62, 110),
  // You.
  { d: diamond(103, 118, 11), fill: MADDER, stroke: EDGE, 'stroke-width': 1.5, ...round },
  // The bundle: cloth tied at the top, with a band of diamonds like a kanga's border.
  {
    d: 'M252 46C238 24 222 26 214 18C216 34 226 46 242 50ZM256 46C270 24 286 26 294 18C292 34 282 46 266 50Z',
    fill: MADDER,
    stroke: EDGE,
    'stroke-width': 1.5,
    ...round,
  },
  {
    d: 'M228 48h52C298 56 306 76 304 100C302 128 286 140 254 140C222 140 206 128 204 100C202 76 210 56 228 48z',
    fill: MADDER,
    stroke: EDGE,
    'stroke-width': 1.5,
    ...round,
  },
  { d: 'M205 92H303M206 112H302', fill: 'none', stroke: PALE, 'stroke-width': 1.5 },
  { d: [222, 238, 254, 270, 286].map((x) => diamond(x, 102, 5)).join(''), fill: OCHRE },
  { d: circle(254, 47, 9), fill: MADDER, stroke: EDGE, 'stroke-width': 1.5 },
  { d: diamond(254, 47, 4), fill: OCHRE },
]

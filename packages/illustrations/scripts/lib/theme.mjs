// The shared stylesheet: muted Pindo colours from packages/tokens/tokens.css, four face tones per material.
// Each material has three base tones (top, lit side, shaded side); the two middle shades are mixes.

const mix = (a, share, b) => `color-mix(in srgb,${a} ${share}%,${b})`

/** `tok` reads the app token with a fallback; forced themes use the literal value. */
function palette(dark, forced) {
  const tok = (name, value) => (forced ? value : `var(${name},${value})`)
  const ink = tok('--color-text', dark ? '#f4eae3' : '#221a1b')
  const bg = tok('--color-bg', dark ? '#191314' : '#fbf8f5')
  const surface = tok('--color-surface', dark ? '#231b1c' : '#ffffff')
  const sunk = tok('--color-surface-sunk', dark ? '#2d2223' : '#eee2da')
  const ochre = dark ? '#c4954a' : '#cf9f4f'
  const leaf = dark ? '#5f8a80' : '#3f635b'
  const madder = dark ? '#a8606b' : '#7d3442'

  // Neighbouring tones stay close, so the shading reads as printed cloth, not as plastic.
  const materials = dark
    ? {
        paper: [mix(surface, 84, ink), mix(surface, 89, ink), mix(surface, 94, ink)],
        mist: [mix(surface, 76, ink), mix(surface, 82, ink), mix(surface, 89, ink)],
        saffron: [ochre, mix(ochre, 88, '#2a1708'), mix(ochre, 76, '#2a1708')],
        leaf: [leaf, mix(leaf, 87, '#0a1a17'), mix(leaf, 74, '#0a1a17')],
        red: [madder, mix(madder, 86, '#22070c'), mix(madder, 72, '#22070c')],
        deep: ['#7a686b', '#66565a', '#524447'],
        sand: ['#a68f7f', '#927c6e', '#7b675b'],
        print: ['#f4eae3', '#ded2cb', '#c6b8b2'],
      }
    : {
        paper: [surface, mix(surface, 95, ink), mix(surface, 90, ink)],
        mist: [sunk, mix(sunk, 94, ink), mix(sunk, 88, ink)],
        saffron: [mix(ochre, 82, '#ffffff'), ochre, mix(ochre, 82, '#5a3a14')],
        leaf: [mix(leaf, 82, '#ffffff'), leaf, mix(leaf, 84, '#0e211d')],
        red: [mix(madder, 84, '#ffffff'), madder, mix(madder, 82, '#2a0910')],
        deep: ['#5d4a4d', '#47373a', '#33272a'],
        sand: ['#ecdccd', '#dcc6b3', '#c6ab97'],
        print: ['#ffffff', '#f4eeea', '#e4d9d2'],
      }

  const vars = {
    '--il-line': dark ? mix(ink, 74, bg) : ink,
    '--il-crease': dark ? mix(ink, 34, bg) : mix(ink, 38, surface),
    '--il-soft': dark ? mix(ink, 52, bg) : mix(ink, 56, surface),
    '--il-ink': dark ? '#191314' : '#221a1b',
    '--il-hole': dark ? '#0e0a0b' : '#3a2b2e',
    '--il-shadow': dark ? '#000000' : '#221a1b',
    '--il-shadow-opacity': dark ? '0.26' : '0.07',
    '--il-saffron': ochre,
    '--il-leaf': leaf,
    '--il-red': madder,
    '--il-paper': dark ? '#f4eae3' : surface,
  }
  for (const [name, [top, lit, shaded]] of Object.entries(materials)) {
    vars[`--${name}-t`] = top
    vars[`--${name}-l`] = lit
    vars[`--${name}-r`] = shaded
  }
  return Object.entries(vars)
    .map(([key, value]) => `${key}:${value}`)
    .join(';')
}

const MATERIALS = ['paper', 'mist', 'saffron', 'leaf', 'red', 'deep', 'sand', 'print']

export const BASE_CSS = [
  `.tw-il{${palette(false, false)};height:auto;max-width:100%;overflow:visible}`,
  `@media (prefers-color-scheme:dark){.tw-il{${palette(true, false)}}}`,
  `:root[data-theme=light] .tw-il{${palette(false, false)}}`,
  `:root[data-theme=dark] .tw-il{${palette(true, false)}}`,
  `.tw-il.tw-il[data-theme=light]{${palette(false, true)}}`,
  `.tw-il.tw-il[data-theme=dark]{${palette(true, true)}}`,
  ...MATERIALS.map((m) => `.tw-il .m-${m}{--t:var(--${m}-t);--l:var(--${m}-l);--r:var(--${m}-r)}`),
  // Printed paper stays light in dark mode, so its own lines stay dark.
  '.tw-il .m-print{--il-line:#221a1b;--il-soft:#7d6a6e;--il-crease:#c9bab3}',
  '.tw-il path{vector-effect:non-scaling-stroke;stroke-linejoin:round;stroke-linecap:round}',
  '.tw-il .f,.tw-il .t{fill:var(--t)}',
  '.tw-il .t{stroke:var(--t);stroke-width:.4}',
  '.tw-il .s0{fill:var(--r);stroke:var(--r);stroke-width:.4}',
  '.tw-il .s1{fill:color-mix(in srgb,var(--r) 66%,var(--l));stroke:color-mix(in srgb,var(--r) 66%,var(--l));stroke-width:.4}',
  '.tw-il .s2{fill:color-mix(in srgb,var(--r) 33%,var(--l));stroke:color-mix(in srgb,var(--r) 33%,var(--l));stroke-width:.4}',
  '.tw-il .s3{fill:var(--l);stroke:var(--l);stroke-width:.4}',
  '.tw-il .o{fill:none;stroke:var(--il-line);stroke-width:.8}',
  '.tw-il .c{fill:none;stroke:var(--il-crease);stroke-width:.5}',
  '.tw-il .h{fill:none;stroke:var(--il-soft);stroke-width:.7}',
  '.tw-il .w{fill:none;stroke:var(--il-line);stroke-width:1.2}',
  '.tw-il .k-ink{fill:var(--il-ink)}',
  '.tw-il .k-line{fill:var(--il-line)}',
  '.tw-il .k-soft{fill:var(--il-soft)}',
  '.tw-il .k-crease{fill:var(--il-crease)}',
  '.tw-il .k-hole{fill:var(--il-hole)}',
  '.tw-il .k-paper{fill:var(--il-paper)}',
  '.tw-il .k-saffron{fill:var(--il-saffron)}',
  '.tw-il .k-leaf{fill:var(--il-leaf)}',
  '.tw-il .k-red{fill:var(--il-red)}',
  '.tw-il .k-glass{fill:var(--il-line);fill-opacity:.09}',
  '.tw-il .k-shine{fill:none;stroke:var(--il-paper);stroke-width:2;opacity:.5}',
  '.tw-il .wave{fill:none;stroke:var(--il-line);stroke-width:1.2}',
  '.tw-il .tick-leaf{fill:none;stroke:#fff;stroke-width:2.4}',
  '.tw-il .sh{fill:var(--il-shadow);fill-opacity:var(--il-shadow-opacity)}',
  '.tw-il--framed{box-sizing:border-box;padding:12px;background:var(--color-surface,#fff);border:1px solid var(--color-border,#d3c3ba);border-radius:var(--radius-md,4px)}',
].join('\n')

export const STILL_CSS =
  '@media (prefers-reduced-motion:reduce){.tw-il *{animation:none!important}}'

const EASE = 'var(--ease-in-out,cubic-bezier(.65,0,.35,1))'

const frame = ({ transform = 'none', opacity }) =>
  `transform:${transform}${opacity === undefined ? '' : `;opacity:${opacity}`}`

/** Keyframes for one figure: a single entrance, and an optional slow loop. */
export function motionCss(name, motions) {
  const out = []
  for (const { id, from, fade, dur = 1.6, delay = 0, origin, loop, once } of motions) {
    const start = { transform: from, opacity: fade ? 0 : undefined }
    const end = { opacity: fade ? 1 : undefined }
    const scope = (mode) => `.tw-il[data-name=${name}][data-motion=${mode}] .a-${id}`
    const anchor = origin ? `transform-box:view-box;transform-origin:${origin};` : ''
    out.push(`@keyframes tw-${id}{${once ?? `from{${frame(start)}}to{${frame(end)}}`}}`)
    out.push(`${scope('once')}{${anchor}animation:tw-${id} ${dur}s ${EASE} ${delay}s 1 both}`)
    out.push(
      `@keyframes tw-${id}-loop{${loop ?? `0%{${frame(start)}}28%,86%{${frame(end)}}100%{${frame(start)}}`}}`,
    )
    out.push(
      `${scope('loop')}{${anchor}animation:tw-${id}-loop 7s ${EASE} ${delay}s infinite both}`,
    )
  }
  return out.join('\n')
}

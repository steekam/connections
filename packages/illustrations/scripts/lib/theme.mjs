// The shared stylesheet: Kanga colours from docs/brand/tokens.css, four face tones per material.
// Each material has three base tones (top, lit side, shaded side); the two middle shades are mixes.

const mix = (a, share, b) => `color-mix(in srgb,${a} ${share}%,${b})`

/** `tok` reads the app token with a fallback; forced themes use the literal value. */
function palette(dark, forced) {
  const tok = (name, value) => (forced ? value : `var(${name},${value})`)
  const ink = tok('--color-text', dark ? '#f3f1e8' : '#1c1e4a')
  const bg = tok('--color-bg', dark ? '#11132b' : '#fbfaf5')
  const surface = tok('--color-surface', dark ? '#1c1f40' : '#ffffff')
  const sunk = tok('--color-surface-sunk', dark ? '#171936' : '#e6e8f5')
  const saffron = tok('--color-frame', dark ? '#f6c33a' : '#f4b400')
  const leaf = tok('--color-success', dark ? '#4fc48c' : '#1e7a4c')
  const red = tok('--color-danger', dark ? '#ff7a86' : '#c4122f')

  const materials = dark
    ? {
        paper: [mix(surface, 82, ink), mix(surface, 90, ink), surface],
        mist: [mix(surface, 74, ink), mix(surface, 84, ink), mix(surface, 94, ink)],
        saffron: [saffron, mix(saffron, 82, '#5a3300'), mix(saffron, 64, '#4a2a00')],
        leaf: [leaf, mix(leaf, 80, '#04261a'), mix(leaf, 62, '#04261a')],
        red: [red, mix(red, 82, '#35000a'), mix(red, 64, '#35000a')],
        deep: ['#7073ad', '#565993', '#3f4278'],
        sand: ['#bda377', '#9c845d', '#786343'],
        print: ['#f3f1e8', '#d3d1d3', '#b4b2bf'],
      }
    : {
        paper: [surface, mix(surface, 93, ink), mix(surface, 85, ink)],
        mist: [sunk, mix(sunk, 91, ink), mix(sunk, 82, ink)],
        saffron: [saffron, mix(saffron, 80, '#a35c00'), mix(saffron, 55, '#9a5200')],
        leaf: [mix(leaf, 82, '#ffffff'), leaf, mix(leaf, 76, '#0b2e1d')],
        red: [mix(red, 82, '#ffffff'), red, mix(red, 76, '#3a0010')],
        deep: ['#474a82', '#31346b', '#1c1e4a'],
        sand: ['#f3dfb4', '#e4c58a', '#c8a064'],
        print: ['#ffffff', '#ececf3', '#d6d7e5'],
      }

  const vars = {
    '--il-line': dark ? mix(ink, 74, bg) : ink,
    '--il-crease': dark ? mix(ink, 34, bg) : mix(ink, 38, surface),
    '--il-soft': dark ? mix(ink, 52, bg) : mix(ink, 56, surface),
    '--il-ink': dark ? '#11132b' : '#1c1e4a',
    '--il-hole': dark ? '#0a0b1c' : '#2a2c5c',
    '--il-shadow': dark ? '#000000' : '#1c1e4a',
    '--il-shadow-opacity': dark ? '0.26' : '0.07',
    '--il-saffron': saffron,
    '--il-leaf': leaf,
    '--il-red': red,
    '--il-paper': dark ? '#f3f1e8' : surface,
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
  '.tw-il .m-print{--il-line:#1c1e4a;--il-soft:#6b6d8f;--il-crease:#b4b5cc}',
  '.tw-il path{vector-effect:non-scaling-stroke;stroke-linejoin:round;stroke-linecap:round}',
  '.tw-il .f,.tw-il .t{fill:var(--t)}',
  '.tw-il .t{stroke:var(--t);stroke-width:.4}',
  '.tw-il .s0{fill:var(--r);stroke:var(--r);stroke-width:.4}',
  '.tw-il .s1{fill:color-mix(in srgb,var(--r) 66%,var(--l));stroke:color-mix(in srgb,var(--r) 66%,var(--l));stroke-width:.4}',
  '.tw-il .s2{fill:color-mix(in srgb,var(--r) 33%,var(--l));stroke:color-mix(in srgb,var(--r) 33%,var(--l));stroke-width:.4}',
  '.tw-il .s3{fill:var(--l);stroke:var(--l);stroke-width:.4}',
  '.tw-il .o{fill:none;stroke:var(--il-line);stroke-width:1.25}',
  '.tw-il .c{fill:none;stroke:var(--il-crease);stroke-width:.75}',
  '.tw-il .h{fill:none;stroke:var(--il-soft);stroke-width:1}',
  '.tw-il .w{fill:none;stroke:var(--il-line);stroke-width:2}',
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
  '.tw-il .k-shine{fill:none;stroke:var(--il-paper);stroke-width:3;opacity:.7}',
  '.tw-il .wave{fill:none;stroke:var(--il-line);stroke-width:2}',
  '.tw-il .tick-leaf{fill:none;stroke:#fff;stroke-width:3.5}',
  '.tw-il .sh{fill:var(--il-shadow);fill-opacity:var(--il-shadow-opacity)}',
  '.tw-il--framed{box-sizing:border-box;padding:12px;background:var(--color-surface,#fff);border:var(--frame-band,12px) solid var(--color-frame,#f4b400);border-radius:var(--radius-lg,16px)}',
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

// The review gallery: every figure in light and dark, with its metaphor.
import { VIEW } from './lib/studio.mjs'

const escape = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')

// Each drawing is written once in a <template>; the page copies it into every place it appears.
const svg = (figure, theme, { state, width = 360, framed = false } = {}) =>
  `<svg viewBox="0 0 ${VIEW.width} ${VIEW.height}" width="${width}" data-use="${figure.id}" class="tw-il${framed ? ' tw-il--framed' : ''}" data-name="${figure.id}" data-theme="${theme}" data-motion="once"${state ? ` data-state="${state}"` : ''} role="img" aria-label="${escape(figure.title)} (${theme}${state ? `, ${state}` : ''})"></svg>`

function card(figure, number) {
  const variants = figure.states.length ? figure.states : ['']
  const panel = (theme) =>
    variants
      .map(
        (state) =>
          `<figure class="panel ${theme}">${svg(figure, theme, { state })}<figcaption>${theme}${state ? ` · ${state}` : ''}</figcaption></figure>`,
      )
      .join('')
  const reveal =
    figure.id === 'related'
      ? `<figure class="panel saffron light">${svg(figure, 'light')}<figcaption>on the saffron reveal screen: force theme="light"</figcaption></figure>`
      : ''
  const framed =
    figure.id === 'welcome'
      ? `<figure class="panel light">${svg(figure, 'light', { width: 300, framed: true })}<figcaption>the framed prop: a kanga border for cards</figcaption></figure>`
      : ''
  return `<section class="card" id="${figure.id}">
<header><h2>${number}. ${escape(figure.title)}</h2><code>&lt;${figure.component} /&gt;</code></header>
<p>${escape(figure.metaphor)}</p>
<p class="meta"><b>Screens:</b> ${escape(figure.screens)}<br><b>Motion:</b> ${escape(figure.motion)}</p>
<div class="panels">${panel('light')}${panel('dark')}${reveal}${framed}</div>
</section>`
}

/** All figures on one sheet at the phone size, to check that they read as one family. */
const sheet = (figures, theme) =>
  `<section class="sheet ${theme}">${figures
    .map(
      (figure) =>
        `<figure>${svg(figure, theme, { width: 240 })}<figcaption>${escape(figure.title)}</figcaption></figure>`,
    )
    .join('')}</section>`

export function previewHtml(figures, css) {
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Tawi illustrations</title>
<style>
${css}
body{margin:0;padding:24px;font:18px/1.5 "Atkinson Hyperlegible Next",system-ui,sans-serif;background:#fbfaf5;color:#1c1e4a}
h1{margin:0 0 4px;font-size:31px}h2{margin:0;font-size:25px}
.bar{display:flex;gap:12px;flex-wrap:wrap;margin:16px 0 24px}
button{min-height:56px;padding:0 20px;border:2px solid #1c1e4a;border-radius:12px;background:#fff;color:inherit;font:inherit;cursor:pointer}
button[aria-pressed=true]{background:#1c1e4a;color:#fbfaf5}
.sheet{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:8px;padding:16px;border-radius:16px;margin-bottom:24px}
.sheet figure,.panel{margin:0;text-align:center}
.sheet.light,.panel.light{background:#fbfaf5;color:#1c1e4a;border:1px solid #c9cbe0}
.sheet.dark,.panel.dark{background:#11132b;color:#f3f1e8;border:1px solid #34375e}
.panel.saffron{background:#f4b400}
.card{margin-bottom:32px;padding:20px;border:1px solid #c9cbe0;border-radius:16px;background:#fff}
.card header{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:baseline}
.card p{max-width:70ch;margin:8px 0}
.meta{color:#3d3f66}
.panels{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:12px}
.panel{border-radius:12px;padding:8px}
figcaption{font-size:16px;opacity:.85;padding:4px}
svg{display:block;margin:0 auto}
body[data-show=light] .dark,body[data-show=dark] .light{display:none}
</style>
<body data-show="both">
<h1>Tawi illustrations</h1>
<div>${figures.length} isometric figures: one camera (45° azimuth, 30° elevation), one scale, one line weight. The drawing shown at rest is the final frame; reduced motion shows it still.</div>
<div class="bar">
<button data-set="both" aria-pressed="true">Light and dark</button>
<button data-set="light" aria-pressed="false">Light</button>
<button data-set="dark" aria-pressed="false">Dark</button>
<button id="replay">Replay motion</button>
<button id="loop" aria-pressed="false">Loop motion</button>
</div>
${sheet(figures, 'light')}
${sheet(figures, 'dark')}
${figures.map((figure, i) => card(figure, i + 1)).join('\n')}
${figures.map((f) => `<template id="art-${f.id}"><svg xmlns="http://www.w3.org/2000/svg">${f.body}</svg></template>`).join('\n')}
<script>
for (const el of document.querySelectorAll('[data-use]')) {
  const art = document.getElementById('art-' + el.dataset.use).content.firstElementChild
  el.append(...art.cloneNode(true).childNodes)
}
const art = () => document.querySelectorAll('svg.tw-il')
const motion = (mode) => art().forEach((el) => {
  el.dataset.motion = 'off'
  el.getBoundingClientRect()
  el.dataset.motion = mode
})
const show = (value) => {
  document.body.dataset.show = value
  document.querySelectorAll('[data-set]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.set === value))
}
document.querySelectorAll('[data-set]').forEach((b) => b.addEventListener('click', () => show(b.dataset.set)))
const loop = document.getElementById('loop')
loop.addEventListener('click', () => {
  const on = loop.getAttribute('aria-pressed') !== 'true'
  loop.setAttribute('aria-pressed', on)
  motion(on ? 'loop' : 'once')
})
document.getElementById('replay').addEventListener('click', () => motion('once'))
// preview.html#light or #dark shows one theme, still, for screenshots.
if (location.hash) {
  show(location.hash.slice(1))
  art().forEach((el) => (el.dataset.motion = 'off'))
}
</script>
</html>
`
}

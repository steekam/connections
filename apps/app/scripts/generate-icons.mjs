// Renders the PWA icons from the Fork mark. Run with `pnpm --filter @tawi/app icons`.
import { mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const SOOT = '#221a1b'
const OCHRE = '#d29a3a'
const COTTON = '#fbf8f5'
const NIGHT = '#172f2c'

// Construction: docs/brand/identity.md, "Mark options for Tawi".
const mark = (line) => `
  <rect x="5" y="5" width="90" height="90" rx="10" fill="none" stroke="${line}" stroke-width="8"/>
  <path d="M50 84V60M50 60L28 26M50 60L72 26" fill="none" stroke="${line}" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M50 47L61 60L50 73L39 60Z" fill="${OCHRE}" stroke="${line}" stroke-width="4" stroke-linejoin="round"/>`

// `scale` is the share of the canvas the mark covers.
const icon = (ground, scale, radius = 0, line = COTTON) => {
  const offset = (100 - 100 * scale) / 2
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <rect width="100" height="100" rx="${radius}" fill="${ground}"/>
  <g transform="translate(${offset} ${offset}) scale(${scale})">${mark(line)}</g>
</svg>
`
}

const publicDir = fileURLToPath(new URL('../public/', import.meta.url))
await mkdir(`${publicDir}icons`, { recursive: true })
await writeFile(`${publicDir}favicon.svg`, icon(COTTON, 0.92, 14, SOOT))

const png = (svg, size, name) =>
  sharp(Buffer.from(svg), { density: (72 * size) / 100 })
    .resize(size, size)
    .png()
    .toFile(`${publicDir}icons/${name}`)

await png(icon(NIGHT, 0.72, 18), 192, 'icon-192.png')
await png(icon(NIGHT, 0.72, 18), 512, 'icon-512.png')
// The square mark must fit inside the maskable safe circle (80% of the canvas).
await png(icon(NIGHT, 0.58), 512, 'icon-maskable-512.png')
await png(icon(NIGHT, 0.72), 180, 'apple-touch-icon.png')
console.log('Wrote favicon.svg and 4 PNG icons')

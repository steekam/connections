// Writes the tester copies in docs/guides from the Help sources in apps/site/src/guides.
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { loadGuides } from '../apps/site/src/lib/guides.ts'
import { renderGuide, renderIndex, testerFileName } from '../apps/site/src/lib/tester.ts'

const root = new URL('../', import.meta.url)
const source = fileURLToPath(new URL('apps/site/src/guides', root))
const target = fileURLToPath(new URL('docs/guides/', root))

const guides = loadGuides(source)
mkdirSync(target, { recursive: true })
for (const name of readdirSync(target)) if (name.endsWith('.md')) rmSync(target + name)
writeFileSync(target + 'README.md', renderIndex(guides))
guides.forEach((guide, i) =>
  writeFileSync(target + testerFileName(guide, i), renderGuide(guide, i, guides)),
)
console.log(`Wrote ${guides.length + 1} files to docs/guides`)

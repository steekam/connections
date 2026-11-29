// Fails the build when the JavaScript a first visit must download grows past its budget, or
// when the tree view stops being loaded on demand.
import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'

const BUDGET_KB = 335
const dist = new URL('../apps/app/dist/', import.meta.url)

const html = readFileSync(new URL('index.html', dist), 'utf8')
const files = [
  ...html.matchAll(/<script[^>]+src="\/(assets\/[^"]+\.js)"/g),
  ...html.matchAll(/<link rel="modulepreload"[^>]+href="\/(assets\/[^"]+\.js)"/g),
].map((match) => match[1])
if (files.length === 0) throw new Error('No scripts found in apps/app/dist/index.html')

let total = 0
for (const file of files) {
  const size = gzipSync(readFileSync(new URL(file, dist))).length / 1000
  total += size
  console.log(`${size.toFixed(1).padStart(7)} kB  ${file}`)
}
console.log(`${total.toFixed(1).padStart(7)} kB  first load, gzipped (budget ${BUDGET_KB} kB)`)

const eager = files.filter((file) => /tree-screen|layout\.worker|finder\.worker/.test(file))
if (eager.length > 0) {
  console.error(
    `The tree view and the finder must load on demand, but the first load has ${eager.join(', ')}`,
  )
  process.exit(1)
}
if (total > BUDGET_KB) {
  console.error(`First-load JavaScript is over budget by ${(total - BUDGET_KB).toFixed(1)} kB`)
  process.exit(1)
}

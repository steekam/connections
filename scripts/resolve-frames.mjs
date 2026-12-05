// Turns the frames of an error report into source positions, using the source maps published with
// the site (or in a local build).
//
//   node scripts/resolve-frames.mjs assets/index-Ab_1.js:3:456 assets/tree-9.js:10:2
//   node scripts/resolve-frames.mjs --from https://tawi.example assets/index-Ab_1.js:3:456
//
// Maps are read from apps/app/dist unless `--from <origin>` names a deployed site. Frames can also
// come from standard input, one a line.
import { readFile } from 'node:fs/promises'
import { resolveFrames } from '../packages/telemetry/src/sourcemap.ts'

const args = process.argv.slice(2)
const fromAt = args.indexOf('--from')
const origin = fromAt >= 0 ? args.splice(fromAt, 2)[1] : undefined
const frames = args.length
  ? args
  : (
      await new Promise((done) => {
        let text = ''
        process.stdin.on('data', (chunk) => (text += chunk)).on('end', () => done(text.split('\n')))
      })
    ).filter(Boolean)

const maps = new Map()
for (const frame of frames) {
  const file = /^(.+\.js):\d+:\d+$/.exec(frame)?.[1]
  if (!file || maps.has(file)) continue
  try {
    const text = origin
      ? await fetch(new URL(`${file}.map`, origin)).then((response) => response.text())
      : await readFile(new URL(`../apps/app/dist/${file}.map`, import.meta.url), 'utf8')
    maps.set(file, JSON.parse(text))
  } catch {
    maps.set(file, undefined)
  }
}
for (const line of resolveFrames(frames, (file) => maps.get(file))) console.log(line)

// Placeholder until WP-17: hashes the built app assets into dist-manifest.json.
import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join, relative } from 'node:path'

const distDir = 'apps/app/dist'

const walk = async (dir) => {
  const entries = await readdir(dir, { withFileTypes: true })
  const files = await Promise.all(
    entries.map((entry) => {
      const path = join(dir, entry.name)
      return entry.isDirectory() ? walk(path) : [path]
    }),
  )
  return files.flat()
}

const files = (await walk(distDir)).toSorted()
const assets = {}
for (const file of files) {
  const hash = createHash('sha256')
    .update(await readFile(file))
    .digest('hex')
  assets[relative(distDir, file)] = `sha256-${hash}`
}

await writeFile('dist-manifest.json', `${JSON.stringify({ version: 1, assets }, null, 2)}\n`)
console.log(`Wrote dist-manifest.json with ${files.length} assets`)

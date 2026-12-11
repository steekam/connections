// A content hash of the files a build reads, so "is dist stale?" does not depend on timestamps
// or on a clean tree. Built outputs record it; verify and deploy compare it.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'

const shared = ['packages', 'pnpm-lock.yaml', 'tsconfig.base.json']
const targets = {
  app: {
    sources: [
      ...shared,
      'apps/app',
      'apps/api',
      'scripts/build-manifest.mjs',
      'scripts/check-bundle.mjs',
    ],
    stampFile: 'dist-manifest.json',
  },
  site: { sources: [...shared, 'apps/site'], stampFile: 'apps/site/dist/.source-stamp' },
}

// Markdown is documentation everywhere but in the site, where the Help guides are pages.
const isUnbuilt = (file) =>
  /(^|\/)test\/|\.(test|spec)\.[cm]?[jt]sx?$/.test(file) ||
  (file.endsWith('.md') && !file.startsWith('apps/site/src/'))

export const head = () => git(['rev-parse', 'HEAD'])

const git = (args) => execFileSync('git', args, { encoding: 'utf8' }).trim()

export const sourceStamp = (target) => {
  const listed = execFileSync(
    'git',
    [
      'ls-files',
      '-z',
      '--cached',
      '--others',
      '--exclude-standard',
      '--',
      ...targets[target].sources,
    ],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  )
    .split('\0')
    .filter((file) => file && !isUnbuilt(file) && existsSync(file))
    .toSorted()
  const hash = createHash('sha256')
  // A build with a feature switched on is not the build a release wants, though the files match.
  if (target === 'app' && process.env.TAWI_PHOTOS === '1') hash.update('TAWI_PHOTOS\0')
  for (const file of listed) hash.update(`${file}\0`).update(readFileSync(file)).update('\0')
  return hash.digest('hex').slice(0, 16)
}

export const builtStamp = (target) => {
  const { stampFile } = targets[target]
  if (!existsSync(stampFile)) return null
  if (target === 'app') return JSON.parse(readFileSync(stampFile, 'utf8')).source ?? null
  return readFileSync(stampFile, 'utf8').trim() || null
}

export const writeStamp = (target) => {
  const { stampFile } = targets[target]
  const stamp = sourceStamp(target)
  if (target === 'app') {
    const manifest = JSON.parse(readFileSync(stampFile, 'utf8'))
    manifest.source = stamp
    manifest.commit = head()
    writeFileSync(stampFile, `${JSON.stringify(manifest, null, 2)}\n`)
  } else {
    writeFileSync(stampFile, `${stamp}\n`)
  }
  return stamp
}

export const isStale = (target) => builtStamp(target) !== sourceStamp(target)

if (import.meta.url === `file://${process.argv[1]}`) {
  const [command, target] = process.argv.slice(2)
  if (!targets[target] || !['write', 'stale', 'print'].includes(command)) {
    console.error('usage: stamp.mjs write|stale|print app|site')
    process.exit(2)
  }
  if (command === 'write') console.log(`stamp ${target}: ${writeStamp(target)}`)
  if (command === 'print') console.log(sourceStamp(target))
  if (command === 'stale') {
    const stale = isStale(target)
    console.log(stale ? `${target} is stale` : `${target} is current`)
    process.exit(stale ? 1 : 0)
  }
}

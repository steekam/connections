#!/usr/bin/env node
// Deploys one half of the product, rebuilding only when its sources changed and skipping the
// deploy when the live half already runs these sources.
//   node scripts/deploy.mjs app|site [--force] [--dry-run]
// "app" is the Worker that serves the app and /api (D1 migrations first); "site" is the landing page.
// What was last deployed is remembered in .wrangler/deployed/<target> on this machine.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { isStale, sourceStamp } from './lib/stamp.mjs'

const [target, ...flags] = process.argv.slice(2)
const force = flags.includes('--force') || process.env.DEPLOY_FORCE === '1'
const dry = flags.includes('--dry-run')
if (!['app', 'site'].includes(target)) {
  console.error('usage: deploy.mjs app|site [--force] [--dry-run]')
  process.exit(2)
}

const api = ['--filter', '@tawi/api', 'exec', 'wrangler']
const commands = {
  app: [
    [...api, 'd1', 'migrations', 'apply', 'tawi-prod', '--env', 'production', '--remote'],
    [...api, 'deploy', '--env', 'production'],
  ],
  site: [[...api, 'deploy', '-c', '../site/wrangler.jsonc']],
}
const buildTask = target === 'app' ? 'build' : 'build:site'

const run = (command, args) => {
  console.log(`$ ${command} ${args.join(' ')}`)
  if (dry) return
  // CI=1 makes wrangler skip its prompts.
  const result = spawnSync(command, args, { stdio: 'inherit', env: { ...process.env, CI: '1' } })
  if (result.status !== 0) process.exit(result.status ?? 1)
}

const deployedFile = `.wrangler/deployed/${target}`
const deployed = existsSync(deployedFile) ? readFileSync(deployedFile, 'utf8').trim() : null
const current = sourceStamp(target)

if (!force && deployed === current) {
  console.log(`deploy:${target} skipped: the sources match what was last deployed (${current})`)
  process.exit(0)
}

if (isStale(target)) {
  run('mise', ['run', buildTask])
} else {
  console.log(`build skipped: ${target} dist matches the sources (${current})`)
}
for (const args of commands[target]) run('pnpm', args)

if (!dry) {
  mkdirSync('.wrangler/deployed', { recursive: true })
  writeFileSync(deployedFile, `${current}\n`)
}
console.log(`deploy:${target} ${dry ? 'planned' : 'done'} (${current})`)

#!/usr/bin/env node
// The one gate for "is this branch good": format, lint, typecheck, unit tests, then e2e on
// chromium and webkit against a fresh server on free ports. Prints one final line:
//   VERIFY PASS chromium 68/68 webkit 61/61 3m12s <sha>
//   VERIFY FAIL <stage or failing tests> <time> <sha> log: <path>
// Run it with `mise run verify -- [--fast] [--affected] [--project chromium,webkit]`.
import { spawn, spawnSync } from 'node:child_process'
import { createServer } from 'node:net'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
  createWriteStream,
} from 'node:fs'
import { join } from 'node:path'
import { isStale } from './lib/stamp.mjs'

const usage = `usage: verify [--fast] [--affected] [--project chromium|webkit[,..]]
  --fast       e2e without @multi tests (single-phone tests only)
  --affected   unit tests and typecheck only for packages changed since the merge base with main
  --project    e2e projects to run (default: chromium,webkit)`

const args = process.argv.slice(2)
const flag = (name) => args.includes(name)
const option = (name) => {
  const at = args.findIndex((arg) => arg === name || arg.startsWith(`${name}=`))
  if (at < 0) return undefined
  return args[at].includes('=') ? args[at].split('=')[1] : args[at + 1]
}
if (flag('--help')) {
  console.log(usage)
  process.exit(0)
}
const fast = flag('--fast')
const affected = flag('--affected')
const projects = (option('--project') ?? 'chromium,webkit').split(',').filter(Boolean)
if (projects.some((name) => !['chromium', 'webkit'].includes(name))) {
  console.error(usage)
  process.exit(2)
}

const started = Date.now()
const run = (command, commandArgs) =>
  spawnSync(command, commandArgs, { encoding: 'utf8' }).stdout.trim()
const sha = run('git', ['rev-parse', '--short', 'HEAD'])
const dirty = run('git', ['status', '--porcelain', '--untracked-files=no']) ? '+dirty' : ''
const label = `${sha}${dirty}`

mkdirSync('.wrangler/verify', { recursive: true })
const runName = `.wrangler/verify/${new Date().toISOString().replace(/[:.]/g, '-')}-${sha}`
const logPath = join(process.cwd(), `${runName}.log`)
// Each run keeps the traces and videos of its own failures, which the next run would delete.
const resultsPath = join(process.cwd(), runName)
const log = createWriteStream(logPath)
const say = (text) => {
  console.error(text)
  log.write(`${text}\n`)
}

const elapsed = () => {
  const seconds = Math.round((Date.now() - started) / 1000)
  return `${Math.floor(seconds / 60)}m${String(seconds % 60).padStart(2, '0')}s`
}

const finish = async (verdict, code) => {
  await new Promise((resolve) => log.end(resolve))
  console.log(verdict)
  process.exit(code)
}
const fail = (what) => finish(`VERIFY FAIL ${what} ${elapsed()} ${label} log: ${logPath}`, 1)

/** Runs a command, streaming its output to the log. Resolves with its exit code. */
const step = (name, command, commandArgs, options = {}) =>
  new Promise((resolve) => {
    say(`\n=== ${name}: ${command} ${commandArgs.join(' ')}`)
    const child = spawn(command, commandArgs, { ...options, stdio: ['ignore', 'pipe', 'pipe'] })
    options.onSpawn?.(child)
    child.stdout.on('data', (chunk) => log.write(chunk))
    child.stderr.on('data', (chunk) => log.write(chunk))
    child.on('close', (code) => resolve(code ?? 1))
  })

const mergeBase = () => {
  const base = run('git', ['rev-parse', '--verify', '--quiet', 'origin/main'])
    ? 'origin/main'
    : 'main'
  return run('git', ['merge-base', 'HEAD', base]) || base
}

const free = (port) =>
  new Promise((resolve) => {
    const server = createServer()
    server.once('error', () => resolve(false))
    server.listen(port, () => server.close(() => resolve(true)))
  })

const alive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/** A port P whose P, P+1 and the two inspector ports (+442, +443) are all free and unclaimed. */
const pickPort = async () => {
  for (let attempt = 0; attempt < 200; attempt++) {
    const port = 8800 + Math.floor(Math.random() * 1000)
    const claim = `.wrangler/verify-${port}.pid`
    if (existsSync(claim) && alive(Number(readFileSync(claim, 'utf8').split('\n')[0]))) continue
    const ports = [port, port + 1, port + 442, port + 443]
    if ((await Promise.all(ports.map(free))).every(Boolean)) return port
  }
  throw new Error('no free port set found')
}

const gate = async (name, command, commandArgs) => {
  const code = await step(name, command, commandArgs)
  if (code !== 0) await fail(name)
  say(`--- ${name} passed (${elapsed()})`)
}

// ---- gates
await gate('format:check', 'mise', ['run', 'format:check'])
await gate('lint', 'mise', ['run', 'lint'])

if (affected) {
  const base = mergeBase()
  const filter = `...[${base}]`
  const listed = run('pnpm', ['--filter', filter, 'list', '--json', '--depth', '-1'])
  const count = listed ? JSON.parse(listed).length : 0
  say(`affected packages since ${base.slice(0, 9)}: ${count}`)
  if (count > 0) {
    await gate('typecheck', 'pnpm', ['--no-sort', '--filter', filter, 'typecheck'])
    await gate('unit', 'pnpm', ['--no-sort', '--filter', filter, 'test'])
  }
} else {
  await gate('typecheck', 'mise', ['run', 'typecheck'])
  await gate('unit', 'mise', ['run', 'test'])
}

// ---- build, only when the sources changed since dist was built
if (isStale('app')) {
  await gate('build', 'mise', ['run', 'build'])
} else {
  say('build skipped: dist matches the sources')
}

// ---- e2e on its own servers
const port = await pickPort()
const pidFile = `.wrangler/verify-${port}.pid`
const jsonPath = join(process.cwd(), `.wrangler/verify/e2e-${port}.json`)
const ports = [port, port + 1, port + 442, port + 443]
let child
const stopServers = () => {
  const pids = new Set()
  if (child?.pid) {
    // The child leads its own process group, so this reaches only what it started.
    try {
      process.kill(-child.pid, 'SIGTERM')
    } catch {}
  }
  // Anything still bound to our four ports was started by this run: they were free when picked.
  for (const p of ports) {
    for (const pid of run('lsof', ['-ti', `tcp:${p}`])
      .split('\n')
      .filter(Boolean))
      pids.add(Number(pid))
  }
  for (const pid of pids) {
    try {
      process.kill(pid, 'SIGTERM')
    } catch {}
  }
  if (existsSync(pidFile)) unlinkSync(pidFile)
  for (const state of [
    `apps/api/.wrangler/e2e-http-${port}`,
    `apps/api/.wrangler/e2e-https-${port}`,
  ]) {
    rmSync(state, { recursive: true, force: true })
  }
}
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    stopServers()
    process.exit(130)
  })
}

const playwright = [
  '--filter',
  'e2e',
  'exec',
  'playwright',
  'test',
  '-c',
  'flashwright.config.ts',
  '--reporter=line,json',
  `--output=${resultsPath}`,
  ...projects.map((name) => `--project=${name}`),
  ...(fast ? ['--grep-invert', '@multi'] : []),
]
say(
  `e2e ports ${port}/${port + 1}${fast ? ' (--fast: no @multi)' : ''}, failures kept in ${resultsPath}`,
)
const code = await step('e2e', 'pnpm', playwright, {
  detached: true,
  env: {
    ...process.env,
    CI: '1',
    E2E_PORT: String(port),
    E2E_REUSE: '0',
    PLAYWRIGHT_JSON_OUTPUT_NAME: jsonPath,
  },
  onSpawn: (spawned) => {
    child = spawned
    writeFileSync(pidFile, `${spawned.pid}\n`)
  },
})
stopServers()

// ---- results
const counts = Object.fromEntries(projects.map((name) => [name, { passed: 0, total: 0 }]))
const failed = []
if (existsSync(jsonPath)) {
  const walk = (suite) => {
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests) {
        const bucket = counts[test.projectName]
        if (!bucket || test.status === 'skipped') continue
        bucket.total++
        if (test.status === 'expected') bucket.passed++
        else if (test.status === 'flaky') bucket.passed++
        else failed.push(`${test.projectName}: ${spec.title}`)
      }
    }
    for (const inner of suite.suites ?? []) walk(inner)
  }
  for (const suite of JSON.parse(readFileSync(jsonPath, 'utf8')).suites) walk(suite)
}
const summary = projects
  .map((name) => `${name} ${counts[name].passed}/${counts[name].total}`)
  .join(' ')
const ran = projects.some((name) => counts[name].total > 0)
if (code !== 0 || failed.length > 0 || !ran) {
  const names = failed
    .slice(0, 3)
    .map((name) => `"${name}"`)
    .join(', ')
  await fail(`${summary} first failing: ${names || 'none recorded (see log)'}`)
}
await finish(`VERIFY PASS ${summary} ${elapsed()} ${label}`, 0)

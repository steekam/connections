import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, test } from 'vitest'

const apiDir = resolve(import.meta.dirname, '../..')
const wrangler = resolve(apiDir, 'node_modules/.bin/wrangler')

interface Bindings {
  readonly vars?: Record<string, string>
  readonly d1_databases?: ReadonlyArray<{
    binding: string
    database_id: string
    migrations_dir: string
  }>
  readonly r2_buckets?: ReadonlyArray<{ binding: string; bucket_name: string }>
  readonly durable_objects?: { bindings: ReadonlyArray<{ name: string; class_name: string }> }
  readonly ratelimits?: ReadonlyArray<{ name: string }>
  readonly analytics_engine_datasets?: ReadonlyArray<{ binding: string }>
}

const stripJsonc = (text: string) => text.replace(/^\s*\/\/.*$/gm, '').replace(/,(\s*[}\]])/g, '$1')

const config = JSON.parse(
  stripJsonc(readFileSync(join(apiDir, 'wrangler.jsonc'), 'utf8')),
) as Bindings & {
  env: Record<'preview' | 'production', Bindings>
}

test.each([
  ['dev', config],
  ['preview', config.env.preview],
  ['production', config.env.production],
] as const)('%s declares every binding the Worker uses', (name, env) => {
  expect(env.vars?.ENVIRONMENT).toBe(name)
  expect(env.d1_databases?.map((d) => [d.binding, d.migrations_dir])).toEqual([
    ['DB', 'migrations'],
  ])
  expect(env.r2_buckets?.map((b) => b.binding)).toEqual(['BLOBS'])
  expect(env.durable_objects?.bindings).toEqual([{ name: 'TREE_SYNC', class_name: 'TreeSync' }])
  expect(env.ratelimits?.map((r) => r.name)).toEqual([
    'AUTH_LIMIT',
    'API_LIMIT',
    'PHOTO_LIMIT',
    'PHOTO_IP_LIMIT',
    'FEEDBACK_LIMIT',
    'TELEMETRY_LIMIT',
  ])
  expect(env.analytics_engine_datasets?.map((d) => d.binding)).toEqual(['EVENTS'])
})

// Production holds the real pilot D1 id (not a secret without account credentials);
// dev and preview stay on placeholders.
test('holds no account id, and only production has real resource ids', () => {
  const ids = [config, config.env.preview].flatMap((env) =>
    (env.d1_databases ?? []).map((d) => d.database_id),
  )
  for (const id of ids) expect(id).toBe('00000000-0000-0000-0000-000000000000')
  expect(readFileSync(join(apiDir, 'wrangler.jsonc'), 'utf8')).not.toMatch(/account_id/)
})

test('the log hashing key is a secret outside dev', () => {
  expect(config.env.preview.vars).not.toHaveProperty('LOG_HASH_KEY')
  expect(config.env.production.vars).not.toHaveProperty('LOG_HASH_KEY')
})

test('wrangler applies every migration to an empty local D1', () => {
  const state = mkdtempSync(join(tmpdir(), 'tawi-d1-'))
  try {
    const result = spawnSync(
      wrangler,
      ['d1', 'migrations', 'apply', 'DB', '--local', '--persist-to', state],
      {
        cwd: apiDir,
        encoding: 'utf8',
        env: { ...process.env, CI: 'true', WRANGLER_SEND_METRICS: 'false' },
      },
    )
    expect(result.status, result.stderr + result.stdout).toBe(0)
    expect(result.stdout).toContain('0001_init.sql')
  } finally {
    rmSync(state, { recursive: true, force: true })
  }
}, 60_000)

test('every environment names its telemetry sinks, and none lists the third-party Sentry sink', () => {
  for (const env of [config, config.env.preview, config.env.production]) {
    const sinks = (env.vars?.TELEMETRY_SINKS ?? '').split(',')
    expect(env.vars?.TELEMETRY_SINKS).toBeTruthy()
    expect(sinks).not.toContain('sentry')
    expect(sinks).not.toContain('beacon')
  }
})

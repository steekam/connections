import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { expect, test } from 'vitest'

const root = resolve(import.meta.dirname, '../../../..')

test('oxlint rejects a crypto import in apps/api', () => {
  const result = spawnSync(
    'node_modules/.bin/oxlint',
    ['--no-ignore', 'apps/api/test/lint-fixtures/forbidden-crypto-import.ts'],
    { cwd: root, encoding: 'utf8' },
  )
  expect(result.status).not.toBe(0)
  expect(result.stdout).toContain('no-restricted-imports')
})

test('oxlint allows the server-safe wire entry point in apps/api', () => {
  const result = spawnSync(
    'node_modules/.bin/oxlint',
    ['--no-ignore', 'apps/api/test/lint-fixtures/allowed-wire-import.ts'],
    { cwd: root, encoding: 'utf8' },
  )
  expect(result.stdout).not.toContain('no-restricted-imports')
  expect(result.status).toBe(0)
})

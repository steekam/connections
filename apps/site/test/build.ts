/** Builds the site once, into a folder of its own, for the tests that read the pages. */
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { TestProject } from 'vitest/node'

declare module 'vitest' {
  interface ProvidedContext {
    built: string
  }
}

export default function build(project: TestProject) {
  const siteDir = resolve(import.meta.dirname, '..')
  const out = mkdtempSync(join(tmpdir(), 'tawi-site-'))
  const result = spawnSync(
    resolve(siteDir, 'node_modules/.bin/astro'),
    ['build', '--outDir', out],
    {
      cwd: siteDir,
      encoding: 'utf8',
      env: { ...process.env, NODE_ENV: 'production', ASTRO_TELEMETRY_DISABLED: '1' },
    },
  )
  if (result.status !== 0) throw new Error(result.stderr + result.stdout)
  project.provide('built', out)
  return () => rmSync(out, { recursive: true, force: true })
}

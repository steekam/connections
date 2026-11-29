import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test } from 'vitest'
import { renderHeadersFile } from '../../src/http/security-headers'

const headersFile = resolve(import.meta.dirname, '../../../app/public/_headers')

test('apps/app/public/_headers matches the headers the Worker sets', () => {
  // To update, from apps/api: node --input-type=module -e "const m = await import('./src/http/security-headers.ts'); (await import('node:fs')).writeFileSync('../app/public/_headers', m.renderHeadersFile())"
  expect(readFileSync(headersFile, 'utf8')).toBe(renderHeadersFile())
})

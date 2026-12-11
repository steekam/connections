import { padme } from '@tawi/api-contract'
import { env, exports } from 'cloudflare:workers'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { redact } from '../../src/log'
import { appFor, authHeaders, b64url, json, newId, seedAccount, seedTree, url } from './helpers'

const MARKER = 'Nyokabi-Wairimu-PLAINTEXT-7741'
const methods = ['log', 'info', 'warn', 'error', 'debug', 'trace'] as const

let captured: unknown[][] = []
beforeEach(() => {
  captured = []
  for (const method of methods) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      captured.push(args)
    })
  }
})
afterEach(() => {
  vi.restoreAllMocks()
})

const output = () =>
  JSON.stringify(captured, (_key, value: unknown) =>
    value instanceof Error ? String(value.stack) : value,
  )

describe('redact', () => {
  test('keeps allow-listed fields with plain values and drops everything else', () => {
    expect(
      redact({
        event: 'request',
        route: '/api/trees/:treeId',
        status: 200,
        durationMs: 12.4,
        body: MARKER,
        email: 'someone@example.com',
        authorization: 'Bearer abc',
        ip: '192.0.2.1',
        treeIdHash: MARKER,
        errorCode: `${MARKER} with spaces`,
        bytes: -1,
      }),
    ).toEqual({ event: 'request', route: '/api/trees/:treeId', status: 200, durationMs: 12 })
  })
})

describe('no request content reaches the logs', () => {
  test('bodies, query strings and headers', async () => {
    const owner = await seedAccount()
    const app = appFor(owner)
    await app.fetch(
      new Request(url('/api/sessions/password/params'), json({ login: `${MARKER}@example.com` })),
    )
    await app.fetch(new Request(url('/api/trees'), json({ id: MARKER })))
    await app.fetch(
      new Request(url(`/api/trees/${newId()}/membership-log?after=${MARKER}`), {
        headers: authHeaders,
      }),
    )
    await app.fetch(new Request(url(`/api/does-not-exist/${MARKER}`)))
    await exports.default.fetch(url('/api/accounts/me'), {
      headers: { Authorization: `Bearer ${MARKER}` },
    })
    await app.fetch(
      new Request(
        url('/api/telemetry/batch'),
        json({ events: [{ code: 'x', appVersion: '1', frames: [MARKER], message: MARKER }] }),
      ),
    )

    expect(captured.length).toBeGreaterThan(0)
    expect(output()).not.toContain(MARKER)
    expect(output()).not.toContain('example.com')
  })

  test('the request log names the route template, not the URL', async () => {
    const owner = await seedAccount()
    const treeId = await seedTree(owner)
    await appFor(owner).fetch(
      new Request(url(`/api/trees/${treeId}/members`), { headers: authHeaders }),
    )
    expect(output()).toContain('/api/trees/:treeId/members')
    expect(output()).not.toContain(treeId)
  })

  test('the request log records the status the client got', async () => {
    const app = appFor(await seedAccount())
    const res = await app.fetch(
      new Request(url('/api/trees'), json({ padding: 'x'.repeat(1100 * 1024) })),
    )
    expect(res.status).toBe(413)
    expect(output()).toContain('"status":413')
    expect(output()).not.toContain('defect')
  })

  test('a defect whose message holds content is logged as a code only', async () => {
    const owner = await seedAccount()
    const treeId = await seedTree(owner)
    const brokenDb = new Proxy(env.DB, {
      get: (target, property) =>
        property === 'prepare'
          ? () => {
              throw new Error(`D1 failed near ${MARKER}`)
            }
          : Reflect.get(target, property),
    })
    const length = padme(1000)
    const res = await appFor(owner, { DB: brokenDb }).fetch(
      new Request(url(`/api/trees/${treeId}/blobs/${newId()}`), {
        method: 'PUT',
        headers: { ...authHeaders, 'Content-Length': String(length) },
        body: new Uint8Array(length),
      }),
    )
    expect(res.status).toBe(500)
    expect(await res.text()).not.toContain(MARKER)
    expect(output()).not.toContain(MARKER)
    expect(output()).toContain('defect')
  })
})

// The roadmap's "server sees no plaintext" scaffold. Later packages extend
// `requests` with their flows; every D1 row and R2 object must stay free of
// the plaintext markers that the fixtures send.
describe('the server stores no plaintext', () => {
  const dumpD1 = async () => {
    const { results } = await env.DB.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'",
    ).all<{ name: string }>()
    const rows: unknown[] = []
    for (const { name } of results)
      rows.push(...(await env.DB.prepare(`SELECT * FROM ${name}`).all()).results)
    return rows
  }

  const dumpR2 = async () => {
    const listed = await env.BLOBS.list()
    return Promise.all(listed.objects.map(async ({ key }) => (await env.BLOBS.get(key))!.text()))
  }

  const toText = (value: unknown) =>
    JSON.stringify(value, (_key, v: unknown) =>
      v instanceof ArrayBuffer || ArrayBuffer.isView(v)
        ? new TextDecoder().decode(
            v instanceof ArrayBuffer ? v : new Uint8Array(v.buffer, v.byteOffset, v.byteLength),
          )
        : v,
    )

  test('after the flows the skeleton implements', async () => {
    const owner = await seedAccount()
    const treeId = await seedTree(owner)
    const app = appFor(owner)
    const length = padme(4000)
    // A client encrypts before upload; random bytes stand in for ciphertext.
    const ciphertext = crypto.getRandomValues(new Uint8Array(length))
    await app.fetch(
      new Request(url(`/api/trees/${treeId}/blobs/${newId()}`), {
        method: 'PUT',
        headers: { ...authHeaders, 'Content-Length': String(length) },
        body: ciphertext,
      }),
    )
    await app.fetch(
      new Request(url('/api/sessions/password/params'), json({ login: `${MARKER}@example.com` })),
    )
    await app.fetch(
      new Request(
        url('/api/trees'),
        json({ id: newId(), name: MARKER, keyWrap: b64url(new TextEncoder().encode(MARKER)) }),
      ),
    )

    const stored = toText(await dumpD1()) + toText(await dumpR2())
    expect(stored.length).toBeGreaterThan(0)
    expect(stored).not.toContain(MARKER)
    expect(stored).not.toContain('example.com')
  })
})

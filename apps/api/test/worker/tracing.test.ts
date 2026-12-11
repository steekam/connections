import { padme } from '@tawi/api-contract'
import { createTelemetry } from '@tawi/telemetry'
import { analyticsEngineSink } from '@tawi/telemetry/sinks/analytics-engine'
import { env } from 'cloudflare:workers'
import { runInDurableObject } from 'cloudflare:test'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { TreeSync } from '../../src/tree-sync'
import { appFor, authHeaders, json, newId, seedAccount, seedTree, url } from './helpers'

const TRACE = '4bf92f3577b34da6a3ce929d0e0e4736'
const traceparent = `00-${TRACE}-00f067aa0ba902b7-01`

let points: { blobs?: string[]; doubles?: number[] }[] = []
let lines: unknown[][] = []
beforeEach(() => {
  points = []
  lines = []
  for (const method of ['log', 'error'] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => void lines.push(args))
  }
})
afterEach(() => vi.restoreAllMocks())

const events = { writeDataPoint: (point: (typeof points)[number]) => void points.push(point) }
const apiPoints = () => points.filter((p) => p.blobs?.[0] === 'api')

const brokenDb = (message: string) =>
  new Proxy(env.DB, {
    get: (target, property) =>
      property === 'prepare'
        ? () => {
            throw new Error(message)
          }
        : Reflect.get(target, property),
  })

const upload = async (headers: Record<string, string>, overrides = {}) => {
  const owner = await seedAccount()
  const treeId = await seedTree(owner)
  const length = padme(1000)
  const res = await appFor(owner, { EVENTS: events as never, ...overrides }).fetch(
    new Request(url(`/api/trees/${treeId}/blobs/${newId()}`), {
      method: 'PUT',
      headers: { ...authHeaders, 'Content-Length': String(length), ...headers },
      body: new Uint8Array(length),
    }),
  )
  return { res, treeId }
}

describe('a 5xx writes a data point with the trace id', () => {
  test('route, status, error code, trace id and release', async () => {
    const { res, treeId } = await upload({ traceparent }, { DB: brokenDb('D1 failed near Amina') })
    expect(res.status).toBe(500)
    const [point] = apiPoints()
    expect(point!.blobs).toEqual([
      'api',
      'dev',
      '/api/trees/:treeId/blobs/:blobId',
      'error',
      expect.stringMatching(/^(lt|gte)/),
      'span',
      TRACE,
      'defect',
      '500',
      '',
      '',
      'api',
    ])
    expect(point!.doubles?.[1]).toBe(500)
    expect(JSON.stringify(points)).not.toContain(treeId)
    expect(JSON.stringify(points)).not.toContain('Amina')
  })

  test('and the log line carries the same trace id and release', async () => {
    await upload({ traceparent }, { DB: brokenDb('boom') })
    const line = lines
      .map((args) => args[0] as Record<string, unknown>)
      .find((l) => l.event === 'request' && l.status === 500)
    expect(line).toMatchObject({ traceId: TRACE, release: 'dev', errorCode: 'defect' })
  })

  test('a request without a trace gets a random one, and a malformed header is ignored', async () => {
    await upload({})
    await upload({ traceparent: `00-${'0'.repeat(32)}-00f067aa0ba902b7-01` })
    await upload({ traceparent: 'not a trace' })
    const ids = apiPoints().map((p) => p.blobs![6])
    expect(ids).toHaveLength(3)
    for (const id of ids) expect(id).toMatch(/^[0-9a-f]{32}$/)
    expect(new Set(ids).size).toBe(3)
    expect(ids).not.toContain(TRACE)
  })

  test('a refused request (429) records the code', async () => {
    const app = appFor(await seedAccount(), { EVENTS: events as never })
    // Over twice the limit of 10, because the requests can straddle two one-minute windows.
    for (let i = 0; i < 21; i++) {
      await app.fetch(new Request(url('/api/sessions/password/params'), json({ login: 'x' })))
    }
    const limited = apiPoints().filter((p) => p.blobs![8] === '429')
    expect(limited.length).toBeGreaterThan(0)
    expect(limited[0]!.blobs![7]).toBe('RateLimited')
  })
})

describe('a refused sync message writes a data point with the trace id', () => {
  const refusedBy = async (message: ArrayBuffer | string, membership: boolean) => {
    const stub = env.TREE_SYNC.get(env.TREE_SYNC.idFromName(`tree:${newId()}`))
    const closed: [number, string][] = []
    await runInDurableObject(stub, async (instance: TreeSync) => {
      instance.telemetry = createTelemetry({
        release: 'abc12345',
        sinks: [analyticsEngineSink(events as never)],
      })
      const socket = {
        deserializeAttachment: () => ({
          accountId: newId(),
          deviceId: newId(),
          live: true,
          traceparent,
        }),
        close: (code: number, reason: string) => void closed.push([code, reason]),
      } as unknown as WebSocket
      void membership
      await instance.webSocketMessage(socket, message)
    })
    return closed
  }

  test('from someone who is not a member', async () => {
    const closed = await refusedBy(new ArrayBuffer(8), false)
    expect(closed).toEqual([[4403, 'not a member']])
    expect(points).toHaveLength(1)
    expect(points[0]!.blobs).toEqual([
      'sync_refused',
      'abc12345',
      '/sync/:treeId',
      'refused',
      '',
      'event',
      TRACE,
      'SyncRefused',
      '',
      '',
      '',
      'treesync',
    ])
  })
})

describe('telemetry never breaks a request', () => {
  test('a sink that throws is swallowed', async () => {
    const throwing = {
      writeDataPoint: () => {
        throw new Error('Analytics Engine is down')
      },
    }
    const { res } = await upload({ traceparent }, { EVENTS: throwing })
    expect(res.status).toBe(201)
  })

  test('TELEMETRY_SINKS picks the sinks: noop and an unavailable sentry write nothing', async () => {
    await upload({}, { TELEMETRY_SINKS: 'noop' })
    await upload({}, { TELEMETRY_SINKS: 'sentry' })
    await upload({}, { TELEMETRY_SINKS: 'otlp-http' })
    expect(points).toEqual([])
    await upload({}, { TELEMETRY_SINKS: 'analytics-engine' })
    expect(apiPoints()).toHaveLength(1)
  })

  test('the console sink writes redacted lines, with the trace id', async () => {
    await upload({ traceparent }, { TELEMETRY_SINKS: 'console' })
    const written = lines.map((args) => args[0] as Record<string, unknown>)
    expect(
      written.some((l) => l.event === 'api' && l.traceId === TRACE && l.release === 'dev'),
    ).toBe(true)
  })
})

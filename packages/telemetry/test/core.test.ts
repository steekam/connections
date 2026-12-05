import { describe, expect, test, vi } from 'vitest'
import { createTelemetry } from '../src/core'
import { consentGate, consoleSink, noopSink } from '../src/sinks/basic'
import { analyticsEngineSink, toDataPoint } from '../src/sinks/analytics-engine'
import { beaconSink } from '../src/sinks/beacon'
import { otlpHttpSink } from '../src/sinks/otlp-http'
import { sentrySink } from '../src/sinks/sentry'
import { parseSinkList, selectSinks } from '../src/sinks/registry'
import { bufferSink, createRingBuffer } from '../src/buffer'
import { formatTraceparent, newTrace } from '../src/trace'
import type { Sink, TelemetryRecord } from '../src/types'

const ULID = '01J9ZK3Q7M8N4P5R6S7T8V9W0X'
const release = 'abc12345'

const capture = () => {
  const records: TelemetryRecord[] = []
  const sink: Sink = { name: 'capture', write: (r) => void records.push(r) }
  return { records, sink }
}

describe('the core API', () => {
  test('span times the work, nests, and records bucketed durations', async () => {
    const { records, sink } = capture()
    let clock = 1000
    const t = createTelemetry({ release, sinks: [sink], now: () => clock })
    const trace = t.startTrace()
    const result = await t.forTrace(trace).span('treesync.flush', { store: 'do' }, async (span) => {
      clock += 120
      span.span('d1.query', { store: 'd1' }, () => (clock += 30))
      span.set({ outcome: 'ok' })
      return 'done'
    })
    expect(result).toBe('done')
    expect(records.map((r) => (r.kind === 'span' ? r.name : r.kind))).toEqual([
      'd1.query',
      'treesync.flush',
    ])
    const [child, parent] = records as Extract<TelemetryRecord, { kind: 'span' }>[]
    expect(parent).toMatchObject({
      trace: { traceId: trace.traceId },
      parentSpanId: trace.spanId,
      durationMs: 250,
      duration: 'lt250ms',
      outcome: 'ok',
      release,
      attrs: { store: 'do', outcome: 'ok' },
    })
    expect(child).toMatchObject({ parentSpanId: parent!.trace.spanId, durationMs: 50 })
    expect(child!.trace.traceId).toBe(trace.traceId)
  })

  test('a span that throws is recorded as an error and the error is rethrown', async () => {
    const { records, sink } = capture()
    const t = createTelemetry({ release, sinks: [sink] })
    expect(() =>
      t.span('boom', {}, () => {
        throw new Error('x')
      }),
    ).toThrow('x')
    await expect(
      t.span('late', {}, async () => {
        throw new Error('y')
      }),
    ).rejects.toThrow('y')
    expect(records.map((r) => r.kind === 'span' && r.outcome)).toEqual(['error', 'error'])
  })

  test('event and timing carry the trace and drop what the allow-list refuses', () => {
    const { records, sink } = capture()
    const drops: string[] = []
    const t = createTelemetry({ release, sinks: [sink], onDrop: (_, d) => void drops.push(d) })
    const trace = newTrace()
    const bound = t.forTrace(trace)
    bound.event('sync_failure', { kind: 'network', accountId: ULID, note: 'Amina' })
    bound.timing('unlock', 1337, { outcome: 'ok' })
    t.event('Not A Name', {})
    expect(records).toHaveLength(2)
    expect(records[0]).toMatchObject({ kind: 'event', trace, attrs: { kind: 'network' } })
    expect(records[1]).toMatchObject({ kind: 'timing', durationMs: 2500, duration: 'lt2500ms' })
    expect(JSON.stringify(records)).not.toContain(ULID)
    expect(drops).toEqual(['accountId', 'note', 'event'])
  })

  test('an error carries type, fingerprint, own frames and the last ten breadcrumbs', () => {
    const { records, sink } = capture()
    const t = createTelemetry({ release, sinks: [sink] })
    for (let i = 0; i < 12; i++) t.breadcrumb('screen', i % 2 ? '/family' : '/me')
    t.breadcrumb('action', 'upload')
    t.breadcrumb('screen', `/family/person/${ULID}`)
    const error = new TypeError('Amina Wanjiru is undefined')
    error.stack = `TypeError: Amina Wanjiru is undefined\n    at open (assets/index-Ab12CdEf.js:1:2034)`
    t.error(error, { screen: '/family' })
    const [record] = records
    expect(record).toMatchObject({
      kind: 'error',
      errorType: 'TypeError',
      release,
      frames: ['assets/index-Ab12CdEf.js:1:2034'],
      attrs: { screen: '/family' },
    })
    if (record?.kind !== 'error') throw new Error('expected an error record')
    expect(record.fingerprint).toMatch(/^[0-9a-f]{8}$/)
    expect(record.breadcrumbs).toHaveLength(10)
    expect(record.breadcrumbs.at(-1)).toEqual({ kind: 'action', name: 'upload' })
    expect(JSON.stringify(record)).not.toContain('Amina')
    expect(JSON.stringify(record)).not.toContain(ULID)
  })

  test('a bad release becomes unknown', () => {
    const { records, sink } = capture()
    createTelemetry({ release: 'Amina Wanjiru', sinks: [sink] }).event('x', {})
    expect(records[0]?.release).toBe('unknown')
  })
})

describe('sinks never break the caller', () => {
  test('a sink that throws or rejects is swallowed, and the others still get the record', async () => {
    const { records, sink } = capture()
    const bad: Sink = {
      name: 'bad',
      write: () => {
        throw new Error('boom')
      },
    }
    const rejecting: Sink = { name: 'rejecting', write: () => Promise.reject(new Error('nope')) }
    const failedFlush: Sink = {
      name: 'flush',
      write: () => {},
      flush: () => Promise.reject(new Error('later')),
    }
    const drops: string[] = []
    const t = createTelemetry({
      release,
      sinks: [bad, rejecting, failedFlush, sink],
      onDrop: (_, d) => void drops.push(d),
    })
    expect(() => t.event('screen', { screen: '/me' })).not.toThrow()
    expect(t.span('ok', {}, () => 7)).toBe(7)
    await expect(t.flush()).resolves.toBeUndefined()
    await Promise.resolve()
    expect(records).toHaveLength(2)
    expect(drops).toContain('bad')
    expect(drops).toContain('rejecting')
    expect(drops).toContain('flush')
  })
})

describe('sink contract: every sink receives the same events', () => {
  const emit = (sinks: Sink[]) => {
    const t = createTelemetry({ release, sinks, now: () => 1_700_000_000_000 })
    const trace = t.startTrace()
    const bound = t.forTrace(trace)
    bound.event('screen', { screen: '/family' })
    bound.event('sync_failure', { kind: 'conflict' })
    bound.timing('unlock', 800, { outcome: 'ok' })
    bound.span('api', { route: '/api/trees', status: 503, outcome: 'error' }, () => {})
    bound.error(Object.assign(new RangeError('x'), { stack: 'at a (assets/a-12345678.js:1:2)' }))
    return trace
  }

  test('console, analytics-engine, beacon, otlp-http and the buffer each see all five', async () => {
    const lines: string[] = []
    const points: unknown[] = []
    const beacons: { headers: Record<string, string>; body: Record<string, unknown> }[] = []
    const otlp: string[] = []
    const buffer = createRingBuffer({ now: () => 1_700_000_000_000 })
    const sinks: Sink[] = [
      noopSink(),
      consoleSink((line) => void lines.push(line)),
      analyticsEngineSink({ writeDataPoint: (p) => void points.push(p) }),
      beaconSink({
        appVersion: '0.0.0',
        fetch: (async (_url: string, init: RequestInit) => {
          beacons.push({
            headers: init.headers as Record<string, string>,
            body: JSON.parse(String(init.body)) as Record<string, unknown>,
          })
          return new Response(null, { status: 204 })
        }) as unknown as typeof fetch,
      }),
      otlpHttpSink({
        endpoint: 'https://collector.example',
        serviceName: 'tawi-test',
        fetch: (async (url: string) => void otlp.push(url)) as unknown as typeof fetch,
      }),
      bufferSink(buffer),
    ]
    const trace = emit(sinks)
    await createTelemetry({ release, sinks }).flush()

    expect(lines).toHaveLength(5)
    expect(points).toHaveLength(5)
    expect((await buffer.entries()).map((e) => e.kind)).toEqual([
      'event',
      'event',
      'timing',
      'span',
      'error',
    ])
    // The beacon sends what the endpoint knows: two events, a timing, and the error.
    expect(beacons.map((b) => b.body['event'])).toEqual([
      'screen',
      'sync_failure',
      'timing',
      'error',
    ])
    // Every sink saw the same trace id.
    for (const line of lines) expect(line).toContain(trace.traceId)
    for (const point of points as { blobs: string[] }[]) expect(point.blobs[6]).toBe(trace.traceId)
    for (const b of beacons) {
      expect(b.headers['traceparent']).toContain(trace.traceId)
    }
    expect(otlp.sort()).toEqual([
      'https://collector.example/v1/logs',
      'https://collector.example/v1/traces',
    ])
  })

  test('the analytics-engine row follows the fixed columns', () => {
    const { records, sink } = capture()
    const t = createTelemetry({ release, sinks: [sink], now: () => 1 })
    const trace = t.startTrace()
    t.forTrace(trace).span(
      'api',
      { route: '/api/trees/:treeId', status: 503, code: 'defect' },
      () => {},
    )
    const point = toDataPoint(records[0]!)
    expect(point.blobs.slice(0, 5)).toEqual(['api', release, '/api/trees/:treeId', 'ok', 'lt50ms'])
    expect(point.blobs[6]).toBe(trace.traceId)
    expect(point.blobs[7]).toBe('defect')
    expect(point.blobs[8]).toBe('503')
    expect(point.doubles).toEqual([50, 503])
    expect(point.indexes).toEqual(['api'])
  })
})

describe('consent gate', () => {
  test('passes nothing until allowed, and follows later changes', () => {
    const { records, sink } = capture()
    let allowed = false
    const t = createTelemetry({ release, sinks: [consentGate(sink, () => allowed)] })
    t.event('screen', { screen: '/me' })
    allowed = true
    t.event('screen', { screen: '/family' })
    allowed = false
    t.event('screen', { screen: '/search' })
    expect(records.map((r) => r.attrs['screen'])).toEqual(['/family'])
  })
})

describe('beacon', () => {
  test('sends the traceparent of the record, or the session when it has none', async () => {
    const calls: RequestInit[] = []
    const session = newTrace()
    const sink = beaconSink({
      appVersion: '1.2.3',
      headers: { 'x-tawi-request': '1' },
      session: () => session,
      fetch: (async (_u: string, init: RequestInit) =>
        void calls.push(init)) as unknown as typeof fetch,
    })
    const t = createTelemetry({ release, sinks: [sink] })
    t.event('screen', { screen: '/me' })
    const own = newTrace()
    t.forTrace(own).timing('unlock', 10)
    expect((calls[0]!.headers as Record<string, string>)['traceparent']).toBe(
      formatTraceparent(session),
    )
    expect((calls[1]!.headers as Record<string, string>)['traceparent']).toBe(
      formatTraceparent(own),
    )
    expect((calls[0]!.headers as Record<string, string>)['x-tawi-request']).toBe('1')
    expect(calls[0]!.credentials).toBe('omit')
    expect(JSON.parse(String(calls[0]!.body))).toEqual({
      event: 'screen',
      appVersion: '1.2.3',
      release,
      screen: '/me',
    })
  })

  test('stays quiet while offline', () => {
    const fetchSpy = vi.fn()
    const t = createTelemetry({
      release,
      sinks: [beaconSink({ appVersion: '1', online: () => false, fetch: fetchSpy as never })],
    })
    t.event('screen', { screen: '/me' })
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})

describe('sink selection by configuration', () => {
  test('parses a comma list and ignores unknown names', () => {
    expect(parseSinkList(' console, analytics-engine ,nonsense,console')).toEqual([
      'console',
      'analytics-engine',
    ])
    expect(parseSinkList(undefined)).toEqual([])
    expect(parseSinkList('')).toEqual([])
  })

  test('builds only what the host offers, and reports the rest as skipped', () => {
    const { sinks, skipped } = selectSinks(['console', 'sentry', 'otlp-http', 'analytics-engine'], {
      console: () => consoleSink(() => {}),
      'otlp-http': () => undefined,
      'analytics-engine': () => {
        throw new Error('no binding')
      },
    })
    expect(sinks.map((s) => s.name)).toEqual(['console'])
    expect(skipped).toEqual(['sentry', 'otlp-http', 'analytics-engine'])
  })
})

test('the Sentry adapter refuses to start without the third-party acknowledgement', () => {
  expect(() => sentrySink({ dsn: 'https://k@o1.ingest.sentry.io/1' } as never)).toThrow(
    /third-party/,
  )
})

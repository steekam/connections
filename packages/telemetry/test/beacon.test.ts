import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createTelemetry } from '../src/core'
import { beaconSink, type BeaconOptions, type DropReason } from '../src/sinks/beacon'
import { consentGate } from '../src/sinks/basic'
import { formatTraceparent, newTrace } from '../src/trace'

type Item = Record<string, unknown>
interface Call {
  readonly init: RequestInit
  readonly events: Item[]
}

const release = 'abc12345'

const setup = (
  respond: () => Response | Promise<Response> = () => new Response(null, { status: 204 }),
  options: Partial<BeaconOptions> = {},
) => {
  const calls: Call[] = []
  const drops: [DropReason, number][] = []
  let hide = (): void => {}
  let open = 0
  let peak = 0
  const sink = beaconSink({
    appVersion: '1.2.3',
    headers: { 'x-tawi-request': '1' },
    onDrop: (reason, count) => void drops.push([reason, count]),
    onPageHide: (flush) => void (hide = flush),
    fetch: (async (_url: string, init: RequestInit) => {
      calls.push({ init, events: (JSON.parse(String(init.body)) as { events: Item[] }).events })
      peak = Math.max(peak, ++open)
      try {
        return await respond()
      } finally {
        open--
      }
    }) as unknown as typeof fetch,
    ...options,
  })
  const t = createTelemetry({ release, sinks: [sink] })
  return { t, sink, calls, drops, hide: () => hide(), peak: () => peak }
}

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

describe('beacon queue', () => {
  test('sends nothing until 10 events are queued, then one request holds them all', async () => {
    const { t, calls } = setup()
    for (let i = 0; i < 9; i++) t.event('screen', { screen: '/me' })
    expect(calls).toHaveLength(0)
    t.event('screen', { screen: '/me' })
    await vi.advanceTimersByTimeAsync(0)
    expect(calls).toHaveLength(1)
    expect(calls[0]!.events).toHaveLength(10)
  })

  test('sends 15 s after the first queued event, and the timer is not reset by later ones', async () => {
    const { t, calls } = setup()
    t.event('screen', { screen: '/me' })
    await vi.advanceTimersByTimeAsync(10_000)
    t.event('screen', { screen: '/me' })
    await vi.advanceTimersByTimeAsync(4_999)
    expect(calls).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(1)
    expect(calls).toHaveLength(1)
    expect(calls[0]!.events).toHaveLength(2)
  })

  test('sends what is queued when the page is hidden or closing', async () => {
    const { t, calls, hide } = setup()
    t.event('screen', { screen: '/me' })
    hide()
    await vi.advanceTimersByTimeAsync(0)
    expect(calls).toHaveLength(1)
    expect(calls[0]!.init.keepalive).toBe(true)
    expect(calls[0]!.init.credentials).toBe('omit')
    t.event('screen', { screen: '/me' })
    hide()
    await vi.advanceTimersByTimeAsync(0)
    expect(calls).toHaveLength(2)
  })

  test('an error goes at once, with the events queued before it', async () => {
    const { t, calls } = setup()
    t.event('screen', { screen: '/me' })
    t.report({ errorType: 'TypeError', frames: [], attrs: { screen: '/me' } })
    await vi.advanceTimersByTimeAsync(0)
    expect(calls).toHaveLength(1)
    expect(calls[0]!.events.map((e) => e['event'])).toEqual(['screen', 'error'])
  })

  test('every item keeps the trace of its own action', async () => {
    const session = newTrace()
    const own = newTrace()
    const { t, sink, calls } = setup(undefined, { session: () => session })
    t.event('screen', { screen: '/me' })
    t.forTrace(own).timing('unlock', 10)
    await sink.flush?.()
    expect(calls[0]!.events.map((e) => e['traceparent'])).toEqual([
      formatTraceparent(session),
      formatTraceparent(own),
    ])
    expect(calls[0]!.events[0]).toMatchObject({ appVersion: '1.2.3', release, screen: '/me' })
    expect((calls[0]!.init.headers as Record<string, string>)['x-tawi-request']).toBe('1')
    expect((calls[0]!.init.headers as Record<string, string>)['traceparent']).toBeUndefined()
  })

  test('never has two requests in flight, and sends the rest afterwards', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    let first = true
    const { t, calls, peak } = setup(async () => {
      if (first) {
        first = false
        await gate
      }
      return new Response(null, { status: 204 })
    })
    for (let i = 0; i < 20; i++) t.event('screen', { screen: '/me' })
    await vi.advanceTimersByTimeAsync(0)
    expect(calls).toHaveLength(1)
    release()
    await vi.advanceTimersByTimeAsync(0)
    expect(calls).toHaveLength(2)
    expect(peak()).toBe(1)
  })

  test('stays quiet while offline, and queues nothing', async () => {
    const { t, sink, calls } = setup(undefined, { online: () => false })
    t.event('screen', { screen: '/me' })
    await sink.flush?.()
    expect(calls).toHaveLength(0)
  })

  test('drops what is queued once reports are turned off', async () => {
    let on = true
    const { t, calls } = setup(undefined, { allowed: () => on })
    t.event('screen', { screen: '/me' })
    on = false
    await vi.advanceTimersByTimeAsync(15_000)
    on = true
    await vi.advanceTimersByTimeAsync(60_000)
    expect(calls).toHaveLength(0)
  })

  test('works behind the consent gate', async () => {
    let on = false
    const { sink, calls } = setup()
    const t = createTelemetry({ release, sinks: [consentGate(sink, () => on)] })
    t.event('screen', { screen: '/me' })
    on = true
    t.event('screen', { screen: '/me' })
    await t.flush()
    expect(calls[0]!.events).toHaveLength(1)
  })
})

describe('compliance on send', () => {
  test('an item that fails validation is dropped and counted, never sent', async () => {
    const { t, sink, calls, drops } = setup(undefined, {
      validate: (item) => item['screen'] !== '/bad',
    })
    t.event('screen', { screen: '/bad' })
    t.event('screen', { screen: '/me' })
    await sink.flush?.()
    expect(calls[0]!.events.map((e) => e['screen'])).toEqual(['/me'])
    expect(drops).toEqual([['invalid', 1]])
  })

  test('a validator that throws counts as a failed check', async () => {
    const { t, sink, calls, drops } = setup(undefined, {
      validate: () => {
        throw new Error('boom')
      },
    })
    t.event('screen', { screen: '/me' })
    await sink.flush?.()
    expect(calls).toHaveLength(0)
    expect(drops).toEqual([['invalid', 1]])
  })

  test('counts the items the server refused from a 200 answer', async () => {
    const { t, sink, drops } = setup(() =>
      Response.json({ accepted: 1, rejected: 2 }, { status: 200 }),
    )
    t.event('screen', { screen: '/me' })
    await sink.flush?.()
    expect(drops).toEqual([['rejected', 2]])
  })
})

describe('when sending fails', () => {
  test.each([
    ['a network failure', () => Promise.reject(new TypeError('offline'))],
    ['a 503', () => new Response(null, { status: 503 })],
  ])('after %s the batch gets one more try, then is dropped', async (_, respond) => {
    const { t, sink, calls, drops } = setup(respond)
    t.event('screen', { screen: '/me' })
    await sink.flush?.()
    expect(calls).toHaveLength(1)
    expect(drops).toEqual([])
    await vi.advanceTimersByTimeAsync(15_000)
    expect(calls).toHaveLength(2)
    expect(drops).toEqual([['failed', 1]])
    await vi.advanceTimersByTimeAsync(120_000)
    expect(calls).toHaveLength(2)
  })

  test('the retry succeeds when the server is back', async () => {
    let up = false
    const { t, sink, calls, drops } = setup(() => new Response(null, { status: up ? 204 : 500 }))
    t.event('screen', { screen: '/me' })
    await sink.flush?.()
    up = true
    await vi.advanceTimersByTimeAsync(15_000)
    expect(calls).toHaveLength(2)
    expect(drops).toEqual([])
  })

  test('any other 4xx drops the batch without a retry', async () => {
    const { t, sink, calls, drops } = setup(() => new Response(null, { status: 400 }))
    t.event('screen', { screen: '/me' })
    await sink.flush?.()
    await vi.advanceTimersByTimeAsync(300_000)
    expect(calls).toHaveLength(1)
    expect(drops).toEqual([['refused', 1]])
  })

  test('a 429 doubles the wait up to 2 minutes, and a success resets it', async () => {
    let status = 429
    const { t, sink, calls } = setup(() => new Response(null, { status }))
    t.event('screen', { screen: '/me' })
    await sink.flush?.()
    expect(calls).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(29_999)
    expect(calls).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(calls).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(calls).toHaveLength(3)
    await vi.advanceTimersByTimeAsync(120_000)
    expect(calls).toHaveLength(4)
    await vi.advanceTimersByTimeAsync(120_000)
    expect(calls).toHaveLength(5)
    status = 204
    await vi.advanceTimersByTimeAsync(120_000)
    expect(calls).toHaveLength(6)
    t.event('screen', { screen: '/me' })
    await vi.advanceTimersByTimeAsync(15_000)
    expect(calls).toHaveLength(7)
  })

  test('a 429 with Retry-After waits that long', async () => {
    const { t, sink, calls } = setup(
      () => new Response(null, { status: 429, headers: { 'Retry-After': '45' } }),
    )
    t.event('screen', { screen: '/me' })
    await sink.flush?.()
    await vi.advanceTimersByTimeAsync(44_999)
    expect(calls).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(calls).toHaveLength(2)
  })

  test('a 429 keeps its batch, and a full queue drops the oldest first', async () => {
    const { t, sink, calls, drops } = setup(() => new Response(null, { status: 429 }))
    for (let i = 0; i < 10; i++) t.event('screen', { screen: '/me' })
    await vi.advanceTimersByTimeAsync(0)
    expect(calls).toHaveLength(1)
    for (let i = 0; i < 95; i++) t.event('sw_update', { update: 'applied' })
    expect(drops.reduce((sum, [, n]) => sum + n, 0)).toBe(5)
    expect(drops.every(([reason]) => reason === 'overflow')).toBe(true)
    expect(calls).toHaveLength(1)
    await sink.flush?.()
    expect(calls).toHaveLength(1)
  })

  test('never throws into the app', async () => {
    const { t, sink } = setup(() => Promise.reject(new Error('x')))
    expect(() => t.event('screen', { screen: '/me' })).not.toThrow()
    await expect(Promise.resolve(sink.flush?.())).resolves.toBeUndefined()
  })
})

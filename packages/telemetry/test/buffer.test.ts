import { describe, expect, test } from 'vitest'
import {
  bufferSink,
  createRingBuffer,
  DEFAULT_MAX_AGE_MS,
  memoryStorage,
  type ActivityEntry,
} from '../src/buffer'
import { createTelemetry } from '../src/core'

const HOUR = 3_600_000
const entry = (at: number, name = 'screen'): ActivityEntry => ({
  at,
  kind: 'event',
  name,
  attrs: { screen: '/family' },
})

describe('eviction', () => {
  test('drops entries older than the maximum age (24 hours by default)', async () => {
    let now = 100 * HOUR
    const buffer = createRingBuffer({ now: () => now })
    buffer.add(entry(now - 25 * HOUR, 'old'))
    buffer.add(entry(now - 23 * HOUR, 'recent'))
    buffer.add(entry(now, 'new'))
    expect((await buffer.entries()).map((e) => e.name)).toEqual(['recent', 'new'])
    now += 2 * HOUR
    expect((await buffer.entries()).map((e) => e.name)).toEqual(['new'])
    expect(DEFAULT_MAX_AGE_MS).toBe(24 * HOUR)
  })

  test('the age limit is configurable', async () => {
    const now = 10 * HOUR
    const buffer = createRingBuffer({ now: () => now, maxAgeMs: HOUR })
    buffer.add(entry(now - 2 * HOUR, 'old'))
    buffer.add(entry(now, 'new'))
    expect((await buffer.entries()).map((e) => e.name)).toEqual(['new'])
  })

  test('keeps the newest entries when there are more than the maximum', async () => {
    const buffer = createRingBuffer({ now: () => 1000, maxEntries: 3 })
    for (let i = 0; i < 6; i++) buffer.add(entry(1000, `e${i}`))
    expect((await buffer.entries()).map((e) => e.name)).toEqual(['e3', 'e4', 'e5'])
  })

  test('keeps the default of 500 entries', async () => {
    const buffer = createRingBuffer({ now: () => 1000 })
    for (let i = 0; i < 600; i++) buffer.add(entry(1000, `e${i}`))
    const kept = await buffer.entries()
    expect(kept).toHaveLength(500)
    expect(kept[0]!.name).toBe('e100')
  })

  test('evicts the oldest first when the size is over the byte limit', async () => {
    const one = JSON.stringify(entry(1000, 'e0')).length
    const buffer = createRingBuffer({ now: () => 1000, maxBytes: one * 3 + 1 })
    for (let i = 0; i < 6; i++) buffer.add(entry(1000, `e${i}`))
    expect((await buffer.entries()).map((e) => e.name)).toEqual(['e3', 'e4', 'e5'])
  })

  test('always keeps the newest entry, even when it alone is over the limit', async () => {
    const buffer = createRingBuffer({ now: () => 1000, maxBytes: 5 })
    buffer.add(entry(1000, 'only'))
    expect((await buffer.entries()).map((e) => e.name)).toEqual(['only'])
  })
})

describe('storage', () => {
  test('survives a restart through the storage, and trims what it loads', async () => {
    const storage = memoryStorage()
    let now = 100 * HOUR
    const first = createRingBuffer({ storage, now: () => now, saveDelayMs: 0 })
    first.add(entry(now - 30 * HOUR, 'stale'))
    first.add(entry(now, 'kept'))
    await first.settle()
    const second = createRingBuffer({ storage, now: () => now })
    expect((await second.entries()).map((e) => e.name)).toEqual(['kept'])
  })

  test('clear empties the buffer and the storage', async () => {
    const storage = memoryStorage()
    const buffer = createRingBuffer({ storage, now: () => 1000, saveDelayMs: 0 })
    buffer.add(entry(1000))
    await buffer.settle()
    await buffer.clear()
    expect(await buffer.entries()).toEqual([])
    expect(await storage.load()).toEqual([])
  })

  test('a storage that fails never breaks the buffer', async () => {
    const buffer = createRingBuffer({
      now: () => 1000,
      saveDelayMs: 0,
      storage: {
        load: () => Promise.reject(new Error('no indexeddb')),
        save: () => Promise.reject(new Error('full')),
      },
    })
    buffer.add(entry(1000, 'still here'))
    await buffer.settle()
    expect((await buffer.entries()).map((e) => e.name)).toEqual(['still here'])
  })
})

describe('what the buffer can hold', () => {
  const ULID = '01J9ZK3Q7M8N4P5R6S7T8V9W0X'

  test('never names, account or tree ids, dates or text, because the core redacts first', async () => {
    const buffer = createRingBuffer({ now: () => 1_700_000_123_456 })
    const t = createTelemetry({
      release: 'abc12345',
      sinks: [bufferSink(buffer)],
      now: () => 1_700_000_123_456,
    })
    t.forTrace(t.startTrace()).event('screen', {
      screen: `/family/person/${ULID}`,
      accountId: ULID,
      treeId: ULID,
      name: 'Amina Wanjiru',
      born: '1961-03-04',
      note: 'she moved to Nakuru in 1987',
    })
    t.event('screen', { screen: '/family/person/:personId', name: 'Amina Wanjiru' })
    t.timing('unlock', 1337, { outcome: 'ok', born: '1961-03-04' })
    const error = new TypeError('Amina Wanjiru was born 1961-03-04')
    error.stack = 'at a (assets/index-Ab12CdEf.js:1:2)'
    t.error(error)
    const text = JSON.stringify(await buffer.entries())
    for (const secret of [ULID, 'Amina', 'Wanjiru', '1961', 'Nakuru', 'moved']) {
      expect(text).not.toContain(secret)
    }
    expect(text).toContain('/family/person/:personId')
  })

  test('the time of an entry is rounded to the minute', async () => {
    const buffer = createRingBuffer({ now: () => 1_700_000_123_456 })
    const t = createTelemetry({
      release: 'abc12345',
      sinks: [bufferSink(buffer)],
      now: () => 1_700_000_123_456,
    })
    t.event('screen', { screen: '/me' })
    const [stored] = await buffer.entries()
    expect(stored!.at % 60_000).toBe(0)
  })
})

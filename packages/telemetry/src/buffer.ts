/**
 * A local ring buffer of what already passed redaction: events, span summaries, timings and
 * errors. It stays on the phone. The person can read it, clear it, and choose per message to
 * send it with feedback. It never holds names, account or tree ids, dates or text; the time of an
 * entry is rounded to the minute.
 */
import type { Attrs, Breadcrumb, Sink, TelemetryRecord } from './types'

export const DEFAULT_MAX_AGE_MS = 24 * 60 * 60 * 1000
export const DEFAULT_MAX_ENTRIES = 500
export const DEFAULT_MAX_BYTES = 256 * 1024

export interface ActivityEntry {
  /** Epoch milliseconds, rounded down to the minute. */
  readonly at: number
  readonly kind: TelemetryRecord['kind']
  readonly name: string
  readonly attrs: Attrs
  readonly trace?: string
  /** Bucket label for a span or timing. */
  readonly duration?: string
  readonly outcome?: string
  readonly fingerprint?: string
  readonly frames?: readonly string[]
  readonly breadcrumbs?: readonly Breadcrumb[]
}

export interface BufferStorage {
  load(): Promise<ActivityEntry[]>
  save(entries: readonly ActivityEntry[]): Promise<void>
}

export const memoryStorage = (): BufferStorage => {
  let held: ActivityEntry[] = []
  return {
    load: async () => held,
    save: async (entries) => void (held = [...entries]),
  }
}

/** One IndexedDB record holds the whole buffer. Throws when IndexedDB is not available. */
export const indexedDbStorage = (database = 'tawi-activity', key = 'entries'): BufferStorage => {
  const open = (): Promise<IDBDatabase> =>
    new Promise((resolve, reject) => {
      const request = indexedDB.open(database, 1)
      request.onupgradeneeded = () => request.result.createObjectStore('buffer')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  const run = async <T>(
    mode: IDBTransactionMode,
    work: (store: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> => {
    const db = await open()
    try {
      return await new Promise<T>((resolve, reject) => {
        const request = work(db.transaction('buffer', mode).objectStore('buffer'))
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
    } finally {
      db.close()
    }
  }
  return {
    load: async () =>
      ((await run('readonly', (s) => s.get(key))) as ActivityEntry[] | undefined) ?? [],
    save: async (entries) => void (await run('readwrite', (s) => s.put([...entries], key))),
  }
}

export interface RingBufferOptions {
  readonly storage?: BufferStorage
  readonly maxAgeMs?: number
  readonly maxEntries?: number
  readonly maxBytes?: number
  readonly now?: () => number
  /** Milliseconds to wait before writing to storage, so a burst is one write. */
  readonly saveDelayMs?: number
}

export interface RingBuffer {
  add(entry: ActivityEntry): void
  /** Entries within the age limit, oldest first. */
  entries(): Promise<ActivityEntry[]>
  clear(): Promise<void>
  /** Waits for pending writes. */
  settle(): Promise<void>
}

const toEntry = (record: TelemetryRecord): ActivityEntry => ({
  at: Math.floor(record.at / 60_000) * 60_000,
  kind: record.kind,
  name: record.kind === 'error' ? record.errorType : record.name,
  attrs: record.attrs,
  ...(record.trace ? { trace: record.trace.traceId } : {}),
  ...(record.kind === 'span' || record.kind === 'timing' ? { duration: record.duration } : {}),
  ...(record.kind === 'span' ? { outcome: record.outcome } : {}),
  ...(record.kind === 'error'
    ? {
        fingerprint: record.fingerprint,
        frames: record.frames,
        breadcrumbs: record.breadcrumbs,
      }
    : {}),
})

const size = (entry: ActivityEntry): number => JSON.stringify(entry).length

export const createRingBuffer = (options: RingBufferOptions = {}): RingBuffer => {
  const storage = options.storage ?? memoryStorage()
  const maxAge = options.maxAgeMs ?? DEFAULT_MAX_AGE_MS
  const maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES
  const now = options.now ?? Date.now
  const delay = options.saveDelayMs ?? 250

  let held: ActivityEntry[] | undefined
  let loading: Promise<void> | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let saving: Promise<void> = Promise.resolve()

  const trim = (entries: ActivityEntry[]): ActivityEntry[] => {
    const cutoff = now() - maxAge
    let kept = entries.filter((entry) => entry.at >= cutoff - 60_000)
    if (kept.length > maxEntries) kept = kept.slice(kept.length - maxEntries)
    let bytes = kept.reduce((sum, entry) => sum + size(entry), 0)
    let drop = 0
    while (bytes > maxBytes && drop < kept.length - 1) bytes -= size(kept[drop++]!)
    return kept.slice(drop)
  }

  const ready = (): Promise<void> =>
    (loading ??= storage.load().then(
      (stored) => {
        // Entries added while loading came after the stored ones.
        held = trim([...stored, ...(held ?? [])])
      },
      () => {
        held ??= []
      },
    ))

  const persist = (): void => {
    saving = saving.then(() => storage.save(held ?? []).catch(() => {}))
  }

  const schedule = (): void => {
    if (timer !== undefined) return
    timer = setTimeout(() => {
      timer = undefined
      persist()
    }, delay)
  }

  return {
    add(entry) {
      held = trim([...(held ?? []), entry])
      void ready().then(schedule)
    },
    async entries() {
      await ready()
      held = trim(held ?? [])
      return [...held]
    },
    async clear() {
      await ready()
      held = []
      persist()
      await saving
    },
    async settle() {
      await ready()
      if (timer !== undefined) {
        clearTimeout(timer)
        timer = undefined
        persist()
      }
      await saving
    },
  }
}

export const bufferSink = (buffer: RingBuffer): Sink => ({
  name: 'buffer',
  write: (record) => buffer.add(toEntry(record)),
  flush: () => buffer.settle(),
})

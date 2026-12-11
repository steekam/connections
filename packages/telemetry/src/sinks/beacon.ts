/**
 * The phone's sink: queues small allow-listed events and sends them in batches to the first-party
 * `/api/telemetry/batch` endpoint. Wrap it in `consentGate` so nothing is queued until the person
 * agrees. Only record kinds the endpoint knows are sent; spans and other events stay local.
 *
 * A batch goes out when 10 events are queued, 15 s after the first one, when the page is hidden,
 * or at once for an error. One batch is in flight at a time.
 */
import { formatTraceparent, newTrace, type TraceContext } from '../trace'
import type { Sink, TelemetryRecord } from '../types'

/** Why events were not sent. Only a reason and a count are ever kept, never a value. */
export type DropReason = 'invalid' | 'refused' | 'failed' | 'overflow' | 'rejected'

export interface BeaconOptions {
  /** The batch endpoint. */
  readonly endpoint?: string
  readonly appVersion: string
  /** Extra headers, such as the app's own request header. */
  readonly headers?: Readonly<Record<string, string>>
  /** The trace to use for a record that has none, usually the session's. */
  readonly session?: () => TraceContext
  readonly online?: () => boolean
  /** Checked again when a batch is sent. Queued events are dropped when it turns false. */
  readonly allowed?: () => boolean
  /** Checks an item against the endpoint's schema. An item that fails is dropped, never sent. */
  readonly validate?: (item: Record<string, unknown>) => boolean
  readonly onDrop?: (reason: DropReason, count: number) => void
  readonly fetch?: typeof fetch
  readonly batchSize?: number
  readonly flushDelayMs?: number
  readonly maxDelayMs?: number
  readonly maxQueued?: number
  /** Calls `flush` when the page is hidden or closing. The default listens on the page. */
  readonly onPageHide?: (flush: () => void) => void
}

export const BATCH_SIZE = 10
export const FLUSH_DELAY_MS = 15_000
export const MAX_DELAY_MS = 120_000
export const MAX_QUEUED = 100

const str = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined)

/** The JSON the endpoint accepts for `record`, or undefined when the phone does not send it. */
export const toWire = (
  record: TelemetryRecord,
  appVersion: string,
): Record<string, unknown> | undefined => {
  const common = { appVersion, release: record.release }
  const a = record.attrs
  if (record.kind === 'event') {
    switch (record.name) {
      case 'screen':
        return { event: 'screen', ...common, screen: str(a['screen']) }
      case 'signup_done':
        return { event: 'signup_done', ...common, lock: str(a['lock']) }
      case 'sync_failure':
        return { event: 'sync_failure', ...common, kind: str(a['kind']) }
      case 'error_code':
        return { event: 'error_code', ...common, code: str(a['code']) }
      case 'module_load_failed':
        return {
          event: 'module_load_failed',
          ...common,
          screen: str(a['screen']) ?? 'other',
          attempt: a['attempt'],
        }
      case 'sw_update':
        return { event: 'sw_update', ...common, update: str(a['update']) }
      case 'vault_rollback_refused':
        return { event: 'vault_rollback_refused', ...common }
      default:
        return undefined
    }
  }
  if (record.kind === 'timing') {
    return {
      event: 'timing',
      ...common,
      name: record.name,
      ms: record.durationMs,
      ...(str(a['outcome']) ? { outcome: str(a['outcome']) } : {}),
    }
  }
  if (record.kind === 'error') {
    return {
      event: 'error',
      ...common,
      type: record.errorType,
      frames: record.frames,
      screen: str(a['screen']) ?? 'other',
      fingerprint: record.fingerprint,
      breadcrumbs: record.breadcrumbs,
    }
  }
  return undefined
}

const defaultOnPageHide = (flush: () => void): void => {
  if (typeof document === 'undefined' || typeof addEventListener !== 'function') return
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush()
  })
  addEventListener('pagehide', flush)
}

interface Queued {
  readonly item: Record<string, unknown>
  failures: number
}

export const beaconSink = (options: BeaconOptions): Sink => {
  const batchSize = options.batchSize ?? BATCH_SIZE
  const baseDelay = options.flushDelayMs ?? FLUSH_DELAY_MS
  const maxDelay = options.maxDelayMs ?? MAX_DELAY_MS
  const maxQueued = options.maxQueued ?? MAX_QUEUED
  const endpoint = options.endpoint ?? '/api/telemetry/batch'
  const queue: Queued[] = []
  let timer: ReturnType<typeof setTimeout> | undefined
  let inFlight = false
  let urgent = false
  let delay = baseDelay
  let blockedUntil = 0

  const drop = (reason: DropReason, count: number): void => {
    if (count > 0) options.onDrop?.(reason, count)
  }

  const arm = (): void => {
    if (timer !== undefined || queue.length === 0) return
    const wait = Math.max(delay, blockedUntil - Date.now())
    timer = setTimeout(() => void flush(), wait)
  }

  const disarm = (): void => {
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
  }

  const afterSend = (): void => {
    inFlight = false
    if ((urgent || queue.length >= batchSize) && Date.now() >= blockedUntil) void flush()
    else arm()
  }

  const trim = (): void => {
    if (queue.length > maxQueued) drop('overflow', queue.splice(0, queue.length - maxQueued).length)
  }

  const retryOnce = (batch: Queued[]): void => {
    const again = batch.filter((entry) => ++entry.failures < 2)
    drop('failed', batch.length - again.length)
    queue.unshift(...again)
  }

  const requeueAfter429 = (batch: Queued[], retryAfter: string | null): void => {
    const seconds = Number(retryAfter)
    delay =
      retryAfter !== null && Number.isFinite(seconds) && seconds > 0
        ? Math.min(seconds * 1000, maxDelay)
        : Math.min(delay * 2, maxDelay)
    blockedUntil = Date.now() + delay
    queue.unshift(...batch)
    trim()
  }

  const flush = async (): Promise<void> => {
    disarm()
    if (options.allowed && !options.allowed()) {
      queue.length = 0
      return
    }
    if (inFlight || queue.length === 0) return
    if (Date.now() < blockedUntil || (options.online && !options.online())) return arm()
    const batch = queue.splice(0, batchSize)
    urgent = false
    inFlight = true
    try {
      const send = options.fetch ?? fetch
      const response = await send(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...options.headers },
        // No session cookie: an event must not be traceable to an account.
        credentials: 'omit',
        keepalive: true,
        body: JSON.stringify({ events: batch.map((entry) => entry.item) }),
      })
      if (response.ok) {
        delay = baseDelay
        blockedUntil = 0
        if (response.status === 200) drop('rejected', await rejectedIn(response))
      } else if (response.status === 429) {
        requeueAfter429(batch, response.headers.get('Retry-After'))
      } else if (response.status >= 500) {
        retryOnce(batch)
      } else {
        drop('refused', batch.length)
      }
    } catch {
      retryOnce(batch)
    } finally {
      afterSend()
    }
  }

  const rejectedIn = async (response: Response): Promise<number> => {
    try {
      const { rejected } = (await response.json()) as { rejected?: unknown }
      return typeof rejected === 'number' ? rejected : 0
    } catch {
      return 0
    }
  }

  ;(options.onPageHide ?? defaultOnPageHide)(() => void flush())

  return {
    name: 'beacon',
    write(record) {
      if (options.online && !options.online()) return
      const body = toWire(record, options.appVersion)
      if (!body) return
      const trace = record.trace ?? options.session?.() ?? newTrace()
      const item = { ...body, traceparent: formatTraceparent(trace) }
      let valid = true
      try {
        valid = options.validate?.(item) ?? true
      } catch {
        valid = false
      }
      if (!valid) return drop('invalid', 1)
      queue.push({ item, failures: 0 })
      trim()
      if (record.kind === 'error') urgent = true
      if (urgent || queue.length >= batchSize) return flush()
      arm()
    },
    flush,
  }
}

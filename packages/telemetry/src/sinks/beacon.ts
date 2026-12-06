/**
 * The phone's sink: sends a small allow-listed event to the first-party `/api/telemetry`
 * endpoint. Wrap it in `consentGate` so nothing is sent until the person agrees. Only record
 * kinds the endpoint knows are sent; spans and other events stay local.
 */
import { formatTraceparent, newTrace, type TraceContext } from '../trace'
import type { Sink, TelemetryRecord } from '../types'

export interface BeaconOptions {
  readonly endpoint?: string
  readonly appVersion: string
  /** Extra headers, such as the app's own request header. */
  readonly headers?: Readonly<Record<string, string>>
  /** The trace to use for a record that has none, usually the session's. */
  readonly session?: () => TraceContext
  readonly online?: () => boolean
  readonly fetch?: typeof fetch
}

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

export const beaconSink = (options: BeaconOptions): Sink => ({
  name: 'beacon',
  write(record) {
    if (options.online && !options.online()) return
    const body = toWire(record, options.appVersion)
    if (!body) return
    const trace = record.trace ?? options.session?.() ?? newTrace()
    const send = options.fetch ?? fetch
    return send(options.endpoint ?? '/api/telemetry', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        traceparent: formatTraceparent(trace),
        ...options.headers,
      },
      // No session cookie: an event must not be traceable to an account.
      credentials: 'omit',
      keepalive: true,
      body: JSON.stringify(body),
    }).then(
      () => undefined,
      () => undefined,
    )
  },
})

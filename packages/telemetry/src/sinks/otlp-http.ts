/**
 * OTLP/JSON export over HTTP, for Cloudflare's tracing destinations or any OpenTelemetry
 * collector. Disabled by default: a host builds it only when `otlp-http` is in its sink list and
 * an endpoint is configured. It exports the records after redaction, so a collector gets the same
 * allow-listed attributes as every other sink, with durations in buckets.
 *
 * Spans go to `<endpoint>/v1/traces`; events, timings and errors go to `<endpoint>/v1/logs`.
 */
import type { Sink, TelemetryRecord } from '../types'

export interface OtlpOptions {
  /** Base URL of the collector, without `/v1/...`. */
  readonly endpoint: string
  readonly headers?: Readonly<Record<string, string>>
  readonly serviceName: string
  readonly fetch?: typeof fetch
  /** Records held before an automatic flush. */
  readonly batchSize?: number
}

type AnyValue = { stringValue: string } | { intValue: string } | { boolValue: boolean }
const attribute = (
  key: string,
  value: string | number | boolean,
): { key: string; value: AnyValue } => ({
  key,
  value:
    typeof value === 'string'
      ? { stringValue: value }
      : typeof value === 'boolean'
        ? { boolValue: value }
        : { intValue: String(Math.trunc(value)) },
})

const nanos = (ms: number): string => `${Math.max(0, Math.trunc(ms))}000000`

const resource = (options: OtlpOptions, release: string) => ({
  attributes: [
    attribute('service.name', options.serviceName),
    attribute('service.version', release),
  ],
})

const scope = { name: '@tawi/telemetry' }

export const buildTracesPayload = (
  records: readonly TelemetryRecord[],
  options: Pick<OtlpOptions, 'serviceName' | 'endpoint'>,
  release: string,
) => ({
  resourceSpans: [
    {
      resource: resource(options as OtlpOptions, release),
      scopeSpans: [
        {
          scope,
          spans: records.flatMap((record) =>
            record.kind === 'span'
              ? [
                  {
                    traceId: record.trace.traceId,
                    spanId: record.trace.spanId,
                    ...(record.parentSpanId ? { parentSpanId: record.parentSpanId } : {}),
                    name: record.name,
                    kind: 1,
                    startTimeUnixNano: nanos(record.at),
                    // The duration is a bucket's upper bound, not a measurement.
                    endTimeUnixNano: nanos(record.at + record.durationMs),
                    attributes: [
                      ...Object.entries(record.attrs).map(([k, v]) => attribute(k, v)),
                      attribute('tawi.duration_bucket', record.duration),
                    ],
                    status: { code: record.outcome === 'ok' ? 1 : 2 },
                  },
                ]
              : [],
          ),
        },
      ],
    },
  ],
})

export const buildLogsPayload = (
  records: readonly TelemetryRecord[],
  options: Pick<OtlpOptions, 'serviceName' | 'endpoint'>,
  release: string,
) => ({
  resourceLogs: [
    {
      resource: resource(options as OtlpOptions, release),
      scopeLogs: [
        {
          scope,
          logRecords: records.flatMap((record) => {
            if (record.kind === 'span') return []
            const extra =
              record.kind === 'error'
                ? [
                    attribute('error.type', record.errorType),
                    attribute('tawi.fingerprint', record.fingerprint),
                    attribute('tawi.frames', record.frames.join(' ')),
                    attribute(
                      'tawi.breadcrumbs',
                      record.breadcrumbs.map((b) => `${b.kind}:${b.name}`).join(' '),
                    ),
                  ]
                : record.kind === 'timing'
                  ? [attribute('tawi.duration_bucket', record.duration)]
                  : []
            return [
              {
                timeUnixNano: nanos(record.at),
                severityNumber: record.kind === 'error' ? 17 : 9,
                severityText: record.kind === 'error' ? 'ERROR' : 'INFO',
                body: { stringValue: record.kind === 'error' ? 'error' : record.name },
                attributes: [
                  ...Object.entries(record.attrs).map(([k, v]) => attribute(k, v)),
                  ...extra,
                ],
                ...(record.trace
                  ? { traceId: record.trace.traceId, spanId: record.trace.spanId }
                  : {}),
              },
            ]
          }),
        },
      ],
    },
  ],
})

export const otlpHttpSink = (options: OtlpOptions): Sink => {
  let held: TelemetryRecord[] = []
  const batch = options.batchSize ?? 50
  const post = async (path: string, body: unknown): Promise<void> => {
    await (options.fetch ?? fetch)(`${options.endpoint.replace(/\/$/, '')}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...options.headers },
      body: JSON.stringify(body),
    })
  }
  const flush = async (): Promise<void> => {
    const records = held
    held = []
    if (records.length === 0) return
    const release = records[0]!.release
    const sends: Promise<void>[] = []
    if (records.some((r) => r.kind === 'span')) {
      sends.push(post('/v1/traces', buildTracesPayload(records, options, release)))
    }
    if (records.some((r) => r.kind !== 'span')) {
      sends.push(post('/v1/logs', buildLogsPayload(records, options, release)))
    }
    await Promise.all(sends)
  }
  return {
    name: 'otlp-http',
    write(record) {
      held.push(record)
      if (held.length >= batch) return flush()
      return undefined
    },
    flush,
  }
}

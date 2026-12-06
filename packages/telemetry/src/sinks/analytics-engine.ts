/**
 * Cloudflare Workers Analytics Engine, one data point per record.
 *
 * Fixed columns (docs/architecture/telemetry-audit.md, "Schema"; extended, never reordered):
 *
 * | column  | holds                                                                  |
 * |---------|------------------------------------------------------------------------|
 * | index1  | name                                                                   |
 * | blob1   | name: event, span or timing name; `error` for errors                   |
 * | blob2   | release (git SHA)                                                      |
 * | blob3   | route or screen template                                               |
 * | blob4   | outcome, or the kind, lock, reason, code or error type that explains it |
 * | blob5   | bucket label: duration, size or count                                  |
 * | blob6   | record kind: event, span, timing, error                                |
 * | blob7   | trace id (32 hex), empty when none                                     |
 * | blob8   | error code                                                             |
 * | blob9   | HTTP status as text                                                    |
 * | blob10  | error fingerprint                                                      |
 * | blob11  | error frames, space separated                                          |
 * | blob12  | origin: phone, api or treesync                                         |
 * | double1 | duration bucket upper bound in ms                                      |
 * | double2 | HTTP status as a number                                                |
 */
import type { Sink, TelemetryRecord } from '../types'

export interface DataPointSink {
  writeDataPoint(point: { indexes?: [string]; blobs?: string[]; doubles?: number[] }): void
}

const text = (value: unknown): string => (value === undefined ? '' : String(value))

export const toDataPoint = (record: TelemetryRecord) => {
  const a = record.attrs
  const name = record.kind === 'error' ? 'error' : record.name
  const detail =
    record.kind === 'span'
      ? record.outcome
      : record.kind === 'error'
        ? record.errorType
        : text(a['outcome'] ?? a['kind'] ?? a['lock'] ?? a['update'] ?? a['reason'] ?? a['code'])
  const bucket =
    record.kind === 'span' || record.kind === 'timing'
      ? record.duration
      : text(a['duration'] ?? a['size'] ?? a['count'] ?? a['queue'])
  return {
    indexes: [name] as [string],
    blobs: [
      name,
      record.release,
      text(a['route'] ?? a['screen']),
      detail,
      bucket,
      record.kind,
      record.trace?.traceId ?? '',
      text(a['code']),
      text(a['status']),
      record.kind === 'error' ? record.fingerprint : '',
      record.kind === 'error' ? record.frames.join(' ') : '',
      text(a['origin']),
    ],
    doubles: [
      record.kind === 'span' || record.kind === 'timing' ? record.durationMs : 0,
      typeof a['status'] === 'number' ? a['status'] : 0,
    ],
  }
}

export const analyticsEngineSink = (dataset: DataPointSink): Sink => ({
  name: 'analytics-engine',
  write: (record) => dataset.writeDataPoint(toDataPoint(record)),
})

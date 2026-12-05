import type { TraceContext } from './trace'
import type { BreadcrumbKind } from './names'

export type Primitive = string | number | boolean
/** Attributes after redaction: allow-listed keys with plain values. */
export type Attrs = Readonly<Record<string, Primitive>>

export interface Breadcrumb {
  readonly kind: BreadcrumbKind
  readonly name: string
}

interface Base {
  /** Build id (git SHA) of the code that produced the record. */
  readonly release: string
  /** Epoch milliseconds, when it happened. */
  readonly at: number
  readonly trace?: TraceContext
  readonly attrs: Attrs
}

export interface EventRecord extends Base {
  readonly kind: 'event'
  readonly name: string
}

export interface SpanRecord extends Base {
  readonly kind: 'span'
  readonly name: string
  readonly trace: TraceContext
  readonly parentSpanId?: string
  /** Upper bound of the duration bucket, in ms. */
  readonly durationMs: number
  readonly duration: string
  readonly outcome: 'ok' | 'error'
}

export interface TimingRecord extends Base {
  readonly kind: 'timing'
  readonly name: string
  /** Upper bound of the duration bucket, in ms. */
  readonly durationMs: number
  readonly duration: string
}

export interface ErrorRecord extends Base {
  readonly kind: 'error'
  readonly errorType: string
  readonly fingerprint: string
  /** `file:line:column` places in our own scripts. Resolved to source files by `sourcemap`. */
  readonly frames: readonly string[]
  /** The last ten screen and action names. */
  readonly breadcrumbs: readonly Breadcrumb[]
}

export type TelemetryRecord = EventRecord | SpanRecord | TimingRecord | ErrorRecord

/**
 * Where records go. Every record is redacted and bucketed before `write` is called, so a sink
 * only formats and ships. A sink may throw or reject: the core swallows both.
 */
export interface Sink {
  readonly name: string
  write(record: TelemetryRecord): void | Promise<void>
  /** Sends anything buffered. Hosts call it from `waitUntil` or on page hide. */
  flush?(): void | Promise<void>
}

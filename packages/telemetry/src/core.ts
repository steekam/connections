import { createBreadcrumbs, type Breadcrumbs } from './breadcrumbs'
import { durationBucket, durationLabel } from './bucket'
import { errorTypeOf, fingerprint as makeFingerprint, parseFrames } from './fingerprint'
import type { BreadcrumbKind } from './names'
import { redactAttrs, validFingerprint, validFrame, validName, validRelease } from './redact'
import { childOf, newTrace, type TraceContext } from './trace'
import type { Attrs, Breadcrumb, Sink, TelemetryRecord } from './types'

export interface TelemetryOptions {
  /** Build id (git SHA). Anything that is not a short SHA, `dev` or `unknown` becomes `unknown`. */
  readonly release: string
  readonly sinks: readonly Sink[]
  readonly now?: () => number
  /** Told what redaction or a sink refused. Tests and the dev console use it; production does not. */
  readonly onDrop?: (what: 'attribute' | 'name' | 'sink', detail: string) => void
}

export interface SpanHandle {
  readonly context: TraceContext
  /** Adds attributes that are only known once the work is done (a status, a count bucket). */
  set(attrs: object): void
  /** A child span of this one. */
  span<T>(name: string, attrs: object, fn: (span: SpanHandle) => T): T
}

/** What a phone reports about an error it caught, already reduced to our own frames. */
export interface ErrorReport {
  readonly errorType: string
  readonly frames: readonly string[]
  readonly fingerprint?: string
  readonly breadcrumbs?: readonly Breadcrumb[]
  readonly attrs?: object
}

export interface Telemetry {
  readonly release: string
  /** A new trace, for one user action or one session. */
  startTrace(): TraceContext
  /** The same API with every call attached to `trace`, and its spans nested under it. */
  forTrace(trace: TraceContext): Telemetry
  /** The same API stamping another release, for records that come from a phone running that build. */
  withRelease(release: string): Telemetry
  /** Runs `fn` and records its duration. Works for sync and async `fn`; errors are rethrown. */
  span<T>(name: string, attrs: object, fn: (span: SpanHandle) => T): T
  event(name: string, attrs?: object): void
  timing(name: string, ms: number, attrs?: object): void
  /** A timing whose value is already a bucket's upper bound, as a phone sends it. */
  bucketedTiming(name: string, bucketMs: number, attrs?: object): void
  /** Reports a caught error: type, fingerprint, own frames and the last ten breadcrumbs. */
  error(error: unknown, context?: object): void
  /** An error report that was already built, for example one that arrived from a phone. */
  report(report: ErrorReport): void
  /** A finished span from a host that times its own work (an Effect span, a Durable Object). */
  finishSpan(span: {
    readonly name: string
    readonly attrs?: object
    readonly trace: TraceContext
    readonly parentSpanId?: string
    readonly startedAt: number
    readonly endedAt: number
    readonly outcome: 'ok' | 'error'
  }): void
  breadcrumb(kind: BreadcrumbKind, name: string): void
  flush(): Promise<void>
}

const isPromiseLike = (value: unknown): value is PromiseLike<unknown> =>
  typeof (value as { then?: unknown } | null)?.then === 'function'

export const createTelemetry = (options: TelemetryOptions): Telemetry => {
  const now = options.now ?? Date.now
  const defaultRelease = validRelease(options.release) ? options.release : 'unknown'
  const breadcrumbs: Breadcrumbs = createBreadcrumbs()
  const drop = options.onDrop ?? (() => {})

  // Every record passes here last. A sink that throws or rejects must not reach the caller.
  const deliver = (record: TelemetryRecord): void => {
    for (const sink of options.sinks) {
      try {
        const result = sink.write(record)
        if (isPromiseLike(result)) result.then(undefined, () => drop('sink', sink.name))
      } catch {
        drop('sink', sink.name)
      }
    }
  }

  const clean = (attrs: object | undefined): Attrs => {
    const { attrs: kept, dropped } = redactAttrs(attrs)
    for (const key of dropped) drop('attribute', key)
    return kept
  }

  const make = (ambient: TraceContext | undefined, release: string): Telemetry => {
    const run = <T>(
      name: string,
      attrs: object,
      fn: (span: SpanHandle) => T,
      parent: TraceContext | undefined,
    ): T => {
      const started = now()
      const trace = parent ? childOf(parent) : newTrace()
      const collected: object[] = [attrs]
      const handle: SpanHandle = {
        context: trace,
        set: (more) => void collected.push(more),
        span: (childName, childAttrs, childFn) => run(childName, childAttrs, childFn, trace),
      }
      const finish = (outcome: 'ok' | 'error'): void => {
        try {
          if (!validName(name)) return drop('name', 'span')
          const ms = Math.max(0, now() - started)
          deliver({
            kind: 'span',
            name,
            release,
            at: started,
            trace,
            ...(parent ? { parentSpanId: parent.spanId } : {}),
            attrs: clean(Object.assign({}, ...collected)),
            durationMs: durationBucket(ms),
            duration: durationLabel(ms),
            outcome,
          })
        } catch {
          // Telemetry never breaks the work it measures.
        }
      }
      let result: T
      try {
        result = fn(handle)
      } catch (error) {
        finish('error')
        throw error
      }
      if (isPromiseLike(result)) {
        return (result as unknown as Promise<unknown>).then(
          (value) => {
            finish('ok')
            return value
          },
          (error: unknown) => {
            finish('error')
            throw error
          },
        ) as T
      }
      finish('ok')
      return result
    }

    const api: Telemetry = {
      release,
      startTrace: newTrace,
      forTrace: (trace) => make(trace, release),
      withRelease: (other) => make(ambient, validRelease(other) ? other : release),
      span: (name, attrs, fn) => run(name, attrs, fn, ambient),
      event(name, attrs) {
        try {
          if (!validName(name)) return drop('name', 'event')
          deliver({
            kind: 'event',
            name,
            release,
            at: now(),
            ...(ambient ? { trace: ambient } : {}),
            attrs: clean(attrs),
          })
        } catch {
          // Dropped.
        }
      },
      bucketedTiming: (name, bucketMs, attrs) => api.timing(name, Math.max(0, bucketMs - 1), attrs),
      timing(name, ms, attrs) {
        try {
          if (!validName(name) || !Number.isFinite(ms)) return drop('name', 'timing')
          deliver({
            kind: 'timing',
            name,
            release,
            at: now(),
            ...(ambient ? { trace: ambient } : {}),
            attrs: clean(attrs),
            durationMs: durationBucket(ms),
            duration: durationLabel(ms),
          })
        } catch {
          // Dropped.
        }
      },
      error(error, context) {
        try {
          const stack = (error as { stack?: unknown } | null | undefined)?.stack
          api.report({
            errorType: errorTypeOf(error),
            frames: parseFrames(stack),
            ...(context ? { attrs: context } : {}),
          })
        } catch {
          // Dropped.
        }
      },
      report(report) {
        try {
          const frames = report.frames.filter(validFrame).slice(0, 5)
          const errorType = errorTypeOf({ name: report.errorType })
          deliver({
            kind: 'error',
            release,
            at: now(),
            ...(ambient ? { trace: ambient } : {}),
            attrs: clean(report.attrs),
            errorType,
            fingerprint:
              report.fingerprint !== undefined && validFingerprint(report.fingerprint)
                ? report.fingerprint
                : makeFingerprint(errorType, frames),
            frames,
            breadcrumbs: report.breadcrumbs ?? breadcrumbs.last(),
          })
        } catch {
          // Dropped.
        }
      },
      finishSpan(span) {
        try {
          if (!validName(span.name)) return drop('name', 'span')
          const ms = Math.max(0, span.endedAt - span.startedAt)
          deliver({
            kind: 'span',
            name: span.name,
            release,
            at: span.startedAt,
            trace: span.trace,
            ...(span.parentSpanId ? { parentSpanId: span.parentSpanId } : {}),
            attrs: clean(span.attrs),
            durationMs: durationBucket(ms),
            duration: durationLabel(ms),
            outcome: span.outcome,
          })
        } catch {
          // Dropped.
        }
      },
      breadcrumb: (kind, name) => breadcrumbs.add(kind, name),
      async flush() {
        await Promise.all(
          options.sinks.map(async (sink) => {
            try {
              await sink.flush?.()
            } catch {
              drop('sink', sink.name)
            }
          }),
        )
      },
    }
    return api
  }

  return make(undefined, defaultRelease)
}

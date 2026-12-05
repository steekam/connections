/**
 * Server telemetry: the core from `@tawi/telemetry` with the Worker's sinks, plus a thin Effect
 * adapter. The core redacts and buckets; this file only chooses sinks (by `TELEMETRY_SINKS`),
 * reads the trace from a request, and bridges Effect's tracer to the core.
 */
import {
  childOf,
  createTelemetry,
  formatTraceparent,
  newTrace,
  noopSink,
  parseSinkList,
  parseTraceparent,
  selectSinks,
  type Telemetry as Core,
  type TraceContext,
} from '@tawi/telemetry'
import { analyticsEngineSink } from '@tawi/telemetry/sinks/analytics-engine'
import { otlpHttpSink } from '@tawi/telemetry/sinks/otlp-http'
import {
  Config,
  ConfigProvider,
  Context,
  Effect,
  Exit,
  Layer,
  Option,
  Redacted,
  References,
  Tracer,
} from 'effect'
import { HttpMiddleware } from 'effect/http'
import type { Env } from './env'
import { logSink } from './log'

/** The sinks `TELEMETRY_SINKS` may name on the server. `beacon` is the phone's and `sentry` is never offered. */
const settings = Config.all({
  sinks: Config.String('TELEMETRY_SINKS').pipe(Config.withDefault('analytics-engine')),
  endpoint: Config.String('OTLP_ENDPOINT').pipe(Config.option),
  headers: Config.Redacted('OTLP_HEADERS').pipe(Config.option),
})

const parseHeaders = (value: string): Record<string, string> =>
  Object.fromEntries(
    value
      .split(',')
      .map((pair) => pair.split('=', 2) as [string, string | undefined])
      .filter((pair): pair is [string, string] => pair[0].trim() !== '' && pair[1] !== undefined)
      .map(([name, v]) => [name.trim(), v.trim()]),
  )

/** Reads the configuration the way Effect does, from the Worker's bindings. */
const readSettings = (env: Env) =>
  Effect.runSync(
    settings
      .parse(
        ConfigProvider.fromUnknown(
          Object.fromEntries(
            Object.entries({
              TELEMETRY_SINKS: env.TELEMETRY_SINKS,
              OTLP_ENDPOINT: env.OTLP_ENDPOINT,
              OTLP_HEADERS: env.OTLP_HEADERS,
            }).filter(([, value]) => value !== undefined),
          ),
        ),
      )
      .pipe(
        Effect.orElseSucceed(() => ({
          sinks: 'analytics-engine',
          endpoint: Option.none<string>(),
          headers: Option.none<Redacted.Redacted<string>>(),
        })),
      ),
  )

export const serverSinks = (env: Env, service: string) => {
  const config = readSettings(env)
  return selectSinks(parseSinkList(config.sinks), {
    noop: noopSink,
    console: logSink,
    'analytics-engine': () => analyticsEngineSink(env.EVENTS),
    'otlp-http': () =>
      Option.isSome(config.endpoint)
        ? otlpHttpSink({
            endpoint: config.endpoint.value,
            serviceName: service,
            ...(Option.isSome(config.headers)
              ? { headers: parseHeaders(Redacted.value(config.headers.value)) }
              : {}),
          })
        : undefined,
  })
}

/** One core per Worker `env` or Durable Object, with the sinks `TELEMETRY_SINKS` names. */
export const makeServerTelemetry = (env: Env, service: 'tawi-api' | 'tawi-treesync'): Core =>
  createTelemetry({ release: env.RELEASE ?? 'unknown', sinks: serverSinks(env, service).sinks })

/** The trace a request carries: the `traceparent` header, or the same value in the query (a WebSocket cannot set headers). */
export const traceOf = (headers: Headers | Record<string, string | undefined>, url?: string) => {
  const header = headers instanceof Headers ? headers.get('traceparent') : headers['traceparent']
  const fromUrl =
    url === undefined ? undefined : new URL(url, 'http://x').searchParams.get('traceparent')
  return parseTraceparent(header ?? fromUrl)
}

/** What the Worker's handlers use: the core, and Effect-shaped helpers. */
export class Telemetry extends Context.Service<
  Telemetry,
  {
    readonly core: Core
    /** Records an event on the request's trace. Never fails. */
    readonly event: (name: string, attrs?: object) => Effect.Effect<void>
    /** Records an error that was caught, with only its type and our own stack frames. */
    readonly error: (error: unknown, attrs?: object) => Effect.Effect<void>
    /** Sends everything the sinks have buffered. Give it to `waitUntil`. */
    readonly flush: Effect.Effect<void>
  }
>()('@tawi/api/Telemetry') {}

export const currentTrace = Effect.map(
  Effect.currentParentSpan.pipe(Effect.option),
  (span): TraceContext | undefined =>
    Option.isSome(span)
      ? { traceId: span.value.traceId, spanId: span.value.spanId, sampled: span.value.sampled }
      : undefined,
)

export const makeTelemetryService = (core: Core) =>
  Telemetry.of({
    core,
    event: (name, attrs) =>
      Effect.map(currentTrace, (trace) =>
        (trace ? core.forTrace(trace) : core).event(name, { origin: 'api', ...attrs }),
      ),
    error: (error, attrs) =>
      Effect.map(currentTrace, (trace) =>
        (trace ? core.forTrace(trace) : core).error(error, { origin: 'api', ...attrs }),
      ),
    flush: Effect.promise(() => core.flush()),
  })

const isHex = (value: string, length: number): boolean =>
  value.length === length && /^[0-9a-f]+$/.test(value)

/**
 * Effect's tracer, replaced by one that hands each finished span to the core. Effect puts URLs and
 * query strings on its own spans, so nothing Effect records is exported as it is: the core keeps
 * only the allow-listed attributes, and a span is exported only if its name is a plain lower-case
 * name (`treesync.flush`) or it is a database span, which becomes `d1.query` without its SQL.
 */
export const bridgeTracer = (core: Core): Tracer.Tracer =>
  Tracer.make({
    span(options) {
      const span = new Tracer.NativeSpan(options)
      const end = span.end.bind(span)
      span.end = (endTime, exit) => {
        end(endTime, exit)
        try {
          if (!isHex(span.traceId, 32) || !isHex(span.spanId, 16)) return
          const database = [...span.attributes.keys()].some((key) => key.startsWith('db.'))
          const ms = Number((endTime - options.startTime) / 1_000_000n)
          const endedAt = Date.now()
          const parent = Option.getOrUndefined(span.parent)
          core.finishSpan({
            name: database ? 'd1.query' : span.name,
            attrs: database ? { store: 'd1', origin: 'api' } : Object.fromEntries(span.attributes),
            trace: { traceId: span.traceId, spanId: span.spanId, sampled: span.sampled },
            ...(parent ? { parentSpanId: parent.spanId } : {}),
            startedAt: endedAt - ms,
            endedAt,
            outcome: Exit.isSuccess(exit) ? 'ok' : 'error',
          })
        } catch {
          // Telemetry never breaks a request.
        }
      }
      return span
    },
  })

/** Provides `Telemetry`, the bridged tracer, and turns off Effect's own HTTP server span (we write ours). */
export const TelemetryLive = (core: Core) =>
  Layer.mergeAll(
    Layer.succeed(Telemetry, makeTelemetryService(core)),
    Layer.succeed(References.Tracer, bridgeTracer(core)),
    Layer.succeed(HttpMiddleware.TracerDisabledWhen, () => true),
  )

/** A server span for one request, a child of the phone's span when it sent one. */
export const requestTrace = (incoming: TraceContext | undefined): TraceContext =>
  childOf(incoming ?? newTrace())

export { formatTraceparent }

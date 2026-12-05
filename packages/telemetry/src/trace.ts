/**
 * Trace context in the W3C `traceparent` format (version 00), so OpenTelemetry and Cloudflare
 * tracing can join a trace that starts on the phone. Ids are random per action or session and
 * never derive from an account, device or tree.
 */

// Every runtime that runs this code has Web Crypto; the declaration keeps packages that do not
// load the DOM types (the API contract) compiling.
declare const crypto: { getRandomValues<T extends Uint8Array>(array: T): T }

export interface TraceContext {
  /** 32 lowercase hex characters, not all zero. */
  readonly traceId: string
  /** 16 lowercase hex characters, not all zero. */
  readonly spanId: string
  readonly sampled: boolean
}

const hex = (bytes: number): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('')

const nonZero = (make: () => string): string => {
  for (;;) {
    const id = make()
    if (/[1-9a-f]/.test(id)) return id
  }
}

export const newTraceId = (): string => nonZero(() => hex(16))
export const newSpanId = (): string => nonZero(() => hex(8))

/** A new trace: random trace id, random root span id. */
export const newTrace = (): TraceContext => ({
  traceId: newTraceId(),
  spanId: newSpanId(),
  sampled: true,
})

/** Same trace, new span id. */
export const childOf = (parent: TraceContext): TraceContext => ({
  traceId: parent.traceId,
  spanId: newSpanId(),
  sampled: parent.sampled,
})

export const formatTraceparent = (context: TraceContext): string =>
  `00-${context.traceId}-${context.spanId}-${context.sampled ? '01' : '00'}`

const traceparent = /^([0-9a-f]{2})-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})(?:-.*)?$/

/**
 * Reads a `traceparent` header. Returns undefined for anything that is not valid W3C trace
 * context: wrong shape, upper case, version `ff`, or an all-zero id. Version 00 must have exactly
 * four fields; later versions may carry more.
 */
export const parseTraceparent = (header: string | null | undefined): TraceContext | undefined => {
  if (typeof header !== 'string') return undefined
  const match = traceparent.exec(header.trim())
  if (!match) return undefined
  const [, version, traceId, spanId, flags] = match as unknown as [
    string,
    string,
    string,
    string,
    string,
  ]
  if (version === 'ff') return undefined
  if (version === '00' && header.trim().length !== 55) return undefined
  if (!/[1-9a-f]/.test(traceId) || !/[1-9a-f]/.test(spanId)) return undefined
  return { traceId, spanId, sampled: (parseInt(flags, 16) & 1) === 1 }
}

export const isTraceId = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{32}$/.test(value) && /[1-9a-f]/.test(value)

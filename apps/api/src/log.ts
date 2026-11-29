import { Effect, Layer, Logger, References } from 'effect'

// The only code in apps/api that writes to the console. Workers Logs keeps
// whatever reaches it, so this logger accepts structured records and keeps only
// allow-listed fields with short, plain values (docs/delivery/deployment.md,
// "Observability without logging content"). Message strings, causes, stack
// traces, bodies, headers, emails and IP addresses never pass.

export const logFields = {
  event: 'name',
  route: 'route',
  method: 'name',
  status: 'count',
  durationMs: 'count',
  treeIdHash: 'hash',
  opCount: 'count',
  bytes: 'count',
  errorCode: 'name',
} as const

export type LogField = keyof typeof logFields
export type LogRecord = { readonly [K in LogField]?: string | number }

const patterns = {
  name: /^[A-Za-z][\w.-]{0,63}$/,
  route: /^\/[\w/:*.-]{0,127}$/,
  hash: /^[0-9a-f]{16}$/,
} as const

const isLogField = (key: string): key is LogField => Object.hasOwn(logFields, key)

const keepValue = (field: LogField, value: unknown): string | number | undefined => {
  const kind = logFields[field]
  if (kind === 'count') {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0
      ? Math.round(value)
      : undefined
  }
  return typeof value === 'string' && patterns[kind].test(value) ? value : undefined
}

/** Returns only the allow-listed fields of `input` whose values have the expected shape. */
export const redact = (input: object): LogRecord => {
  const out: { [K in LogField]?: string | number } = {}
  for (const [key, value] of Object.entries(input)) {
    if (!isLogField(key)) continue
    const kept = keepValue(key, value)
    if (kept !== undefined) out[key] = kept
  }
  return out
}

const isPlainObject = (value: unknown): value is object =>
  typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype

export const redactingLogger = Logger.make(({ message, logLevel, fiber }) => {
  const parts = Array.isArray(message) ? message : [message]
  const record: { [K in LogField]?: string | number } = {}
  Object.assign(record, redact(fiber.getRef(References.CurrentLogAnnotations)))
  for (const part of parts) if (isPlainObject(part)) Object.assign(record, redact(part))
  if (record.event === undefined) record.event = 'unstructured'
  const line = { level: logLevel, ...record }
  // oxlint-disable-next-line no-console -- the redacting logger is the one place that writes logs
  if (logLevel === 'Error' || logLevel === 'Fatal') console.error(line)
  // oxlint-disable-next-line no-console -- the redacting logger is the one place that writes logs
  else console.log(line)
})

/** Replaces every default logger (including the tracer logger) with the redacting logger. */
export const LoggerLive = Layer.mergeAll(
  Logger.layer([redactingLogger]),
  Layer.succeed(References.MinimumLogLevel, 'Info'),
)

/** Logs one structured record. Fields off the allow-list are dropped, not reported. */
export const logEvent = (record: LogRecord & { readonly event: string }) => Effect.log(record)

const hex = (bytes: ArrayBuffer): string =>
  Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('')

/** HMAC of the tree id with a key and the UTC day, so log lines link within a day but not across days. */
export const hashTreeId = (key: string, treeId: string, now: Date) =>
  Effect.promise(async () => {
    const encoder = new TextEncoder()
    const hmacKey = await crypto.subtle.importKey(
      'raw',
      encoder.encode(key),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    )
    const day = now.toISOString().slice(0, 10)
    const mac = await crypto.subtle.sign('HMAC', hmacKey, encoder.encode(`${day}:${treeId}`))
    return hex(mac).slice(0, 16)
  })

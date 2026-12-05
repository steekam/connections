import type { Sink, TelemetryRecord } from '../types'

/** Drops everything. The default when no sink is configured. */
export const noopSink = (): Sink => ({ name: 'noop', write: () => {} })

/** One readable line per record, for development. Pass `write` to route it elsewhere. */
export const consoleSink = (write: (line: string) => void = defaultWrite): Sink => ({
  name: 'console',
  write: (record) => write(formatLine(record)),
})

// oxlint-disable-next-line no-console -- the dev sink exists to print
function defaultWrite(line: string): void {
  console.debug(line)
}

export const formatLine = (record: TelemetryRecord): string => {
  const trace = record.trace ? ` trace=${record.trace.traceId}` : ''
  const attrs = Object.entries(record.attrs)
    .map(([key, value]) => `${key}=${String(value)}`)
    .join(' ')
  const head = `[tawi ${record.release}] ${record.kind}`
  switch (record.kind) {
    case 'span':
      return `${head} ${record.name} ${record.outcome} ${record.duration}${trace} ${attrs}`.trimEnd()
    case 'timing':
      return `${head} ${record.name} ${record.duration}${trace} ${attrs}`.trimEnd()
    case 'error':
      return `${head} ${record.errorType} ${record.fingerprint} ${record.frames.join(' ')}${trace} ${attrs}`.trimEnd()
    case 'event':
      return `${head} ${record.name}${trace} ${attrs}`.trimEnd()
  }
}

/** Passes records to `inner` only while `allowed()` says the person has agreed. */
export const consentGate = (inner: Sink, allowed: () => boolean): Sink => ({
  name: inner.name,
  write: (record) => (allowed() ? inner.write(record) : undefined),
  ...(inner.flush ? { flush: () => (allowed() ? inner.flush?.() : undefined) } : {}),
})

/** Passes every record to every sink, as one sink. */
export const fanOut = (sinks: readonly Sink[]): Sink => ({
  name: sinks.map((sink) => sink.name).join('+'),
  write: (record) => void sinks.forEach((sink) => void sink.write(record)),
  flush: async () => void (await Promise.all(sinks.map((sink) => sink.flush?.()))),
})

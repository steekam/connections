/**
 * Sentry adapter stub. NOT enabled anywhere in this repository.
 *
 * Sentry is a third-party host. Sending it an error report breaks the rule that nothing leaves
 * first-party Cloudflare infrastructure, so no host lists `sentry` in its sink factories and
 * `TELEMETRY_SINKS=sentry` is ignored. This file exists so the switch is a configuration change,
 * not a rewrite. What turning it on costs in privacy, CSP and the privacy text is listed in
 * docs/architecture/telemetry.md ("Switching on Sentry").
 */
import type { ErrorRecord, Sink } from '../types'

export interface SentryOptions {
  /** `https://<public key>@<host>/<project id>` */
  readonly dsn: string
  /** Must be true. Forces the caller to have read the privacy notes. */
  readonly acknowledgeThirdParty: true
  readonly fetch?: typeof fetch
}

/** The Sentry event for an error record. Frames are bundle positions; upload the source maps to resolve them. */
export const toSentryEvent = (record: ErrorRecord) => ({
  timestamp: record.at / 1000,
  platform: 'javascript',
  level: 'error',
  release: record.release,
  fingerprint: [record.fingerprint],
  exception: {
    values: [
      {
        type: record.errorType,
        stacktrace: {
          frames: [...record.frames].reverse().map((frame) => {
            const [, filename = frame, lineno = '0', colno = '0'] =
              /^(.+):(\d+):(\d+)$/.exec(frame) ?? []
            return { filename, lineno: Number(lineno), colno: Number(colno), in_app: true }
          }),
        },
      },
    ],
  },
  breadcrumbs: record.breadcrumbs.map((crumb) => ({ category: crumb.kind, message: crumb.name })),
  tags: { ...record.attrs },
  ...(record.trace ? { contexts: { trace: { trace_id: record.trace.traceId } } } : {}),
})

export const sentrySink = (options: SentryOptions): Sink => {
  if (options.acknowledgeThirdParty !== true) {
    throw new Error('Sentry is a third-party host: see docs/architecture/telemetry.md')
  }
  const dsn = new URL(options.dsn)
  const project = dsn.pathname.replace('/', '')
  const url = `${dsn.protocol}//${dsn.host}/api/${project}/envelope/`
  return {
    name: 'sentry',
    async write(record) {
      if (record.kind !== 'error') return
      const event = toSentryEvent(record)
      const envelope = [
        JSON.stringify({ sent_at: new Date().toISOString(), dsn: options.dsn }),
        JSON.stringify({ type: 'event' }),
        JSON.stringify(event),
      ].join('\n')
      await (options.fetch ?? fetch)(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-sentry-envelope' },
        body: envelope,
      })
    },
  }
}

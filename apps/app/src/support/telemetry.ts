/** Sends allow-listed events (brief 39), and keeps the last error codes for the feedback form. */
import type { ErrorCode, TelemetryEvent } from '@tawi/api-contract'
import { apiErrorCodes, requestHeader, type SyncFailureKind } from '@tawi/api-contract/names'
import { appVersion } from './build'
import { reportsAllowed } from './consent'

type WithoutVersion<E> = E extends unknown ? Omit<E, 'appVersion'> : never

export const track = (event: WithoutVersion<TelemetryEvent>): void => {
  if (!reportsAllowed() || !navigator.onLine) return
  void fetch('/api/telemetry', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', [requestHeader]: '1' },
    // No session cookie: an event must not be traceable to an account.
    credentials: 'omit',
    keepalive: true,
    body: JSON.stringify({ ...event, appVersion }),
  }).catch(() => {
    // A report that cannot be sent is dropped.
  })
}

const recent: ErrorCode[] = []

export const rememberError = (code: ErrorCode): void => {
  recent.push(code)
  if (recent.length > 5) recent.shift()
}

export const recentErrorCodes = (): ErrorCode[] => [...recent]

const isApiErrorCode = (tag: string): tag is (typeof apiErrorCodes)[number] =>
  (apiErrorCodes as readonly string[]).includes(tag)

/** Records a refused or failed call to the server by its code alone. */
export const reportApiFailure = (tag: string | undefined): void => {
  if (tag === undefined || !isApiErrorCode(tag)) return
  rememberError(tag)
  track({ event: 'error_code', code: tag })
}

export const reportSyncFailure = (kind: SyncFailureKind): void =>
  track({ event: 'sync_failure', kind })

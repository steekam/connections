/**
 * The phone's telemetry front door. Everything here is synchronous and cheap, and can be called
 * before the telemetry code has loaded: calls wait in a short queue until
 * `telemetry-runtime.ts` (the core, the local activity buffer and the sinks) arrives on idle,
 * or at once when an error needs reporting. That keeps the first load small.
 *
 * Nothing here knows which sinks are in use; the build chooses them (`telemetrySinks`).
 */
import type { ErrorCode } from '@tawi/api-contract'
import { apiErrorCodes, type SyncFailureKind, type WayKind } from '@tawi/api-contract/names'
import type { ActionName, BreadcrumbKind, SwUpdateStage, TimingName } from '@tawi/telemetry/names'
import { formatTraceparent, newTrace, type TraceContext } from '@tawi/telemetry/trace'
import type { Runtime } from './telemetry-runtime'

type Operation = (runtime: Runtime) => void

const PENDING_LIMIT = 100
const pending: Operation[] = []
let runtime: Runtime | undefined
let loading: Promise<Runtime | undefined> | undefined
let scheduled = false

const apply = (op: Operation, rt: Runtime): void => {
  try {
    op(rt)
  } catch {
    // Telemetry never breaks the app.
  }
}

/** Loads the runtime once. Resolves to undefined if the chunk cannot be fetched. */
export const loadTelemetry = (): Promise<Runtime | undefined> =>
  (loading ??= import('./telemetry-runtime').then(
    (module) => {
      runtime = module.createRuntime()
      for (const op of pending.splice(0)) apply(op, runtime)
      return runtime
    },
    () => {
      pending.length = 0
      return undefined
    },
  ))

const whenIdle = (): void => {
  if (scheduled) return
  scheduled = true
  const go = () => void loadTelemetry()
  if (typeof requestIdleCallback === 'function') requestIdleCallback(go, { timeout: 3000 })
  else setTimeout(go, 1500)
}

const run = (op: Operation, urgent = false): void => {
  if (runtime) return apply(op, runtime)
  if (pending.length < PENDING_LIMIT) pending.push(op)
  if (urgent) void loadTelemetry()
  else whenIdle()
}

/** Calls `op` with the loaded runtime, loading it if needed. For the activity screens. */
export const withTelemetry = async <T>(
  op: (runtime: Runtime) => Promise<T>,
): Promise<T | undefined> => {
  const rt = await loadTelemetry()
  return rt ? op(rt) : undefined
}

// --- Traces --------------------------------------------------------------------------------------

const session = newTrace()
let active: TraceContext | undefined

/** Where API requests that belong to no action are traced: one random id for this page load. */
export const sessionTrace = (): TraceContext => session

/** The `traceparent` header value for a request made now. */
export const traceparent = (): string => formatTraceparent(active ?? session)

/** A new trace for one user action: an upload, an unlock, a sync, a sign-in. */
export const makeTrace = (name: ActionName): TraceContext => {
  run((rt) => rt.t.breadcrumb('action', name))
  return newTrace()
}

/** Runs `fn` with `trace` as the trace of every API request it makes. */
export const within = async <T>(trace: TraceContext, fn: () => Promise<T>): Promise<T> => {
  const previous = active
  active = trace
  try {
    return await fn()
  } finally {
    if (active === trace) active = previous
  }
}

/**
 * One user action with its own trace id. The id goes on every API request `fn` makes (as
 * `traceparent`), so the server's log and data points for it can be found from a report. When
 * `timingName` is given the elapsed time is reported as a bucket.
 */
export const action = async <T>(
  name: ActionName,
  fn: () => Promise<T>,
  timingName?: TimingName,
): Promise<T> => {
  const trace = makeTrace(name)
  const started = performance.now()
  const finish = (outcome: 'ok' | 'fail'): void => {
    const ms = performance.now() - started
    const endedAt = Date.now()
    run((rt) => {
      rt.t.finishSpan({
        name: `action.${name}`,
        attrs: { action: name, outcome: outcome === 'ok' ? 'ok' : 'fail', origin: 'phone' },
        trace,
        startedAt: endedAt - ms,
        endedAt,
        outcome: outcome === 'ok' ? 'ok' : 'error',
      })
      if (timingName) rt.t.forTrace(trace).timing(timingName, ms, { outcome, origin: 'phone' })
    })
  }
  try {
    const value = await within(trace, fn)
    finish('ok')
    return value
  } catch (error) {
    finish('fail')
    throw error
  }
}

// --- Events --------------------------------------------------------------------------------------

/** A phone timing, reported as a bucket and kept in the activity buffer. */
export const timing = (name: TimingName, ms: number, outcome: 'ok' | 'fail' = 'ok'): void => {
  const trace = active ?? session
  run((rt) => rt.t.forTrace(trace).timing(name, ms, { outcome, origin: 'phone' }))
}

export const crumb = (kind: BreadcrumbKind, name: string): void =>
  run((rt) => rt.t.breadcrumb(kind, name))

export const trackScreen = (screen: string): void => {
  const trace = active ?? session
  run((rt) => {
    rt.t.breadcrumb('screen', screen)
    rt.t.forTrace(trace).event('screen', { screen, origin: 'phone' })
  })
}

export const trackSignUp = (lock: 'passkey' | 'password'): void => {
  const trace = active ?? session
  run((rt) => rt.t.forTrace(trace).event('signup_done', { lock, origin: 'phone' }))
}

/** A way back in was set up on this phone: the kind only, never who or what. */
export const trackWay = (kind: WayKind): void => {
  const trace = active ?? session
  run((rt) => rt.t.forTrace(trace).event('way_set_up', { kind, origin: 'phone' }))
}

export const reportSyncFailure = (kind: SyncFailureKind): void => {
  const trace = active ?? session
  run((rt) => rt.t.forTrace(trace).event('sync_failure', { kind, origin: 'phone' }))
}

/** A screen's script could not be fetched, even after trying again. Loads the runtime at once, since a reload may follow. */
export const reportModuleLoadFailed = (screen: string, attempt: number): void => {
  const trace = active ?? session
  run(
    (rt) => rt.t.forTrace(trace).event('module_load_failed', { screen, attempt, origin: 'phone' }),
    true,
  )
}

/** What happened to a waiting app update: offered, applied or failed to install. */
export const reportSwUpdate = (update: SwUpdateStage): void => {
  const trace = active ?? session
  run((rt) => rt.t.forTrace(trace).event('sw_update', { update, origin: 'phone' }), true)
}

/** The server showed an older vault than this phone had seen, and the phone refused it. */
export const reportVaultRollbackRefused = (): void => {
  const trace = active ?? session
  run((rt) => rt.t.forTrace(trace).event('vault_rollback_refused', { origin: 'phone' }), true)
}

/** An error that was caught. Loads the runtime at once, so the report is not left in the queue. */
export const trackError = (report: {
  errorType: string
  frames: string[]
  screen: string
}): void => {
  const trace = active ?? session
  run(
    (rt) =>
      rt.t.forTrace(trace).report({
        errorType: report.errorType,
        frames: report.frames,
        attrs: { screen: report.screen, origin: 'phone' },
      }),
    true,
  )
}

// --- Recent error codes, for the feedback form ---------------------------------------------------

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
  const trace = active ?? session
  run((rt) => rt.t.forTrace(trace).event('error_code', { code: tag, origin: 'phone' }))
}

/**
 * Error reports: the type of error, where in our own files it happened, a fingerprint that groups
 * the same error, and the last ten breadcrumbs. The message is never read, because it can quote
 * family data.
 */
import { errorTypes, type ErrorType } from '@tawi/api-contract/names'
import { screenTemplate } from './screen-name'
import { rememberError, trackError } from './telemetry'

const REPORTS_PER_PAGE_LOAD = 5

export const errorType = (error: unknown): ErrorType => {
  const name = (error as { name?: unknown } | null | undefined)?.name
  return errorTypes.find((type) => type === name) ?? 'Other'
}

/** The first places in the stack that are in this origin's built scripts, as file:line:column. */
export const ownFrames = (stack: string, origin: string): string[] => {
  const frames: string[] = []
  for (const part of stack.split(`${origin}/`).slice(1)) {
    const frame = /^((?:assets\/[\w.-]+|sw)\.js:\d+:\d+)/.exec(part)?.[1]
    if (frame) frames.push(frame)
    if (frames.length === 5) break
  }
  return frames
}

const seen = new Set<string>()

export const reportError = (error: unknown): void => {
  const type = errorType(error)
  rememberError(type)
  const stack = (error as { stack?: unknown } | null | undefined)?.stack
  const frames = typeof stack === 'string' ? ownFrames(stack, window.location.origin) : []
  const key = `${type} ${frames[0]}`
  if (seen.size >= REPORTS_PER_PAGE_LOAD || seen.has(key)) return
  seen.add(key)
  trackError({ errorType: type, frames, screen: screenTemplate(window.location.pathname) })
}

/** Call once, before the app renders. */
export const watchErrors = (): void => {
  window.addEventListener('error', (event) => reportError(event.error))
  window.addEventListener('unhandledrejection', (event) => reportError(event.reason))
}

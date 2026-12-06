/**
 * The phone's recent activity, in plain words. What the person reads here is exactly what the
 * buffer holds, and exactly what goes with a feedback message when they choose to send it.
 */
import type { Feedback } from '@tawi/api-contract'
import type { ActivityEntry } from '@tawi/telemetry/buffer'
import { withTelemetry } from './telemetry'

export const readActivity = async (): Promise<ActivityEntry[]> =>
  (await withTelemetry((rt) => rt.buffer.entries())) ?? []

export const clearActivity = async (): Promise<void> => {
  await withTelemetry((rt) => rt.buffer.clear())
}

/** The entries as the feedback endpoint takes them. */
export const forFeedback = (entries: readonly ActivityEntry[]): NonNullable<Feedback['activity']> =>
  entries as NonNullable<Feedback['activity']>

const durations: Record<string, string> = {
  lt50ms: 'under 0.05 seconds',
  lt100ms: 'under 0.1 seconds',
  lt250ms: 'under 0.25 seconds',
  lt500ms: 'under half a second',
  lt1s: 'under 1 second',
  lt2500ms: 'under 2.5 seconds',
  lt5s: 'under 5 seconds',
  lt10s: 'under 10 seconds',
  gte10s: '10 seconds or more',
}

const timings: Record<string, string> = {
  boot: 'Starting Tawi',
  start_to_interactive: 'Starting Tawi',
  signup: 'Making the account',
  unlock: 'Unlocking',
  first_upload: 'The first copy going to the server',
  saved_everywhere: 'A change reaching the server',
  sync_round_trip: 'Catching up with the server',
  open_tree: 'Opening the tree',
}

const actions: Record<string, string> = {
  upload: 'Sending the family to the server',
  unlock: 'Opening the phone',
  sync: 'Syncing',
  'sign-in': 'Signing in',
  'sign-up': 'Making the account',
  'open-tree': 'Opening the tree',
}

const time = (at: number): string => {
  const date = new Date(at)
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

const length = (entry: ActivityEntry): string =>
  entry.duration ? (durations[entry.duration] ?? entry.duration) : 'some time'

const failed = (entry: ActivityEntry): boolean => {
  const outcome = entry.attrs['outcome'] ?? entry.outcome
  return outcome === 'fail' || outcome === 'error'
}

export const describe = (entry: ActivityEntry): string => {
  const at = time(entry.at)
  switch (entry.kind) {
    case 'timing':
      return `${at}  ${timings[entry.name] ?? entry.name} ${failed(entry) ? 'failed after' : 'took'} ${length(entry)}`
    case 'span': {
      const action = String(entry.attrs['action'] ?? entry.name.replace(/^action\./, ''))
      return `${at}  ${actions[action] ?? action} ${failed(entry) ? 'failed after' : 'took'} ${length(entry)}`
    }
    case 'error':
      return `${at}  Something went wrong: ${entry.name} (group ${entry.fingerprint ?? 'unknown'})`
    case 'event':
      if (entry.name === 'screen')
        return `${at}  Opened ${String(entry.attrs['screen'] ?? 'a screen')}`
      if (entry.name === 'sync_failure') {
        return `${at}  Syncing had a problem: ${String(entry.attrs['kind'] ?? 'unknown')}`
      }
      if (entry.name === 'error_code') {
        return `${at}  The server refused a request: ${String(entry.attrs['code'] ?? 'unknown')}`
      }
      if (entry.name === 'signup_done') return `${at}  Made an account`
      if (entry.name === 'module_load_failed') return `${at}  A screen could not be loaded`
      if (entry.name === 'sw_update') {
        return `${at}  App update: ${String(entry.attrs['update'] ?? 'unknown')}`
      }
      if (entry.name === 'vault_rollback_refused') {
        return `${at}  Refused an older copy of the account vault from the server`
      }
      return `${at}  ${entry.name}`
  }
}

export const summary = (entries: readonly ActivityEntry[]): string =>
  `${entries.length} ${entries.length === 1 ? 'event' : 'events'}`

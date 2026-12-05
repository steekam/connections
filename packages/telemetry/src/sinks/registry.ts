import { sinkNames, type SinkName } from '../names'
import type { Sink } from '../types'

/** `TELEMETRY_SINKS` and its build-time twin: a comma list of sink names, unknown names ignored. */
export const parseSinkList = (value: string | undefined): SinkName[] => {
  const names: SinkName[] = []
  for (const part of (value ?? '').split(',')) {
    const name = part.trim()
    if ((sinkNames as readonly string[]).includes(name) && !names.includes(name as SinkName)) {
      names.push(name as SinkName)
    }
  }
  return names
}

/**
 * What a host can build. A host lists only the sinks it supports, so selection by name can never
 * enable one the host did not offer: `sentry` is not offered by any host in this repository.
 */
export type SinkFactories = Partial<Record<SinkName, () => Sink | undefined>>

export interface Selected {
  readonly sinks: Sink[]
  /** Names that were asked for but not built (not offered, or missing configuration). */
  readonly skipped: SinkName[]
}

export const selectSinks = (names: readonly SinkName[], factories: SinkFactories): Selected => {
  const sinks: Sink[] = []
  const skipped: SinkName[] = []
  for (const name of names) {
    let sink: Sink | undefined
    try {
      sink = factories[name]?.()
    } catch {
      sink = undefined
    }
    if (sink) sinks.push(sink)
    else skipped.push(name)
  }
  return { sinks, skipped }
}

// Loads libsodium. The standard build serves every primitive except Argon2id. The sumo build
// (a second, larger WASM module) is imported only when a password or spoken code is stretched.
import standard from 'libsodium-wrappers'
import { fail } from './errors'

export type Sodium = typeof standard
type SumoModule = typeof import('libsodium-wrappers-sumo')
export type SodiumSumo = SumoModule['default']

let ready = false
let readyPromise: Promise<void> | undefined
let sumoPromise: Promise<SodiumSumo> | undefined

export function init(): Promise<void> {
  readyPromise ??= standard.ready.then(() => {
    ready = true
  })
  return readyPromise
}

export function sodium(): Sodium {
  if (!ready) fail('not-initialised')
  return standard
}

export function loadSumo(): Promise<SodiumSumo> {
  sumoPromise ??= import('libsodium-wrappers-sumo')
    .then(async (module) => {
      await module.default.ready
      return module.default
    })
    .catch((error: unknown) => {
      // The chunk is loaded lazily and may fail offline; let the next attempt retry.
      sumoPromise = undefined
      throw error
    })
  return sumoPromise
}

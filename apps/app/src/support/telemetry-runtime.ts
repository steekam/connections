/**
 * The phone's telemetry runtime: the core with the sinks this build offers, and the local activity
 * buffer. Loaded on idle (`support/telemetry.ts`), so it stays out of the first load.
 *
 * Sinks come from the build (`telemetrySinks`), and the remote ones sit behind the consent switch.
 * The activity buffer is always on, because it never leaves the phone by itself.
 */
import { TelemetryItem } from '@tawi/api-contract'
import { requestHeader } from '@tawi/api-contract/names'
import {
  consentGate,
  consoleSink,
  createTelemetry,
  noopSink,
  parseSinkList,
  selectSinks,
  type Telemetry,
} from '@tawi/telemetry'
import {
  bufferSink,
  createRingBuffer,
  indexedDbStorage,
  memoryStorage,
  type BufferStorage,
  type RingBuffer,
} from '@tawi/telemetry/buffer'
import { countLabel } from '@tawi/telemetry/bucket'
import { beaconSink } from '@tawi/telemetry/sinks/beacon'
import { Result, Schema } from 'effect'
import { appBuild, appVersion, telemetrySinks } from './build'
import { reportsAllowed } from './consent'
import { sessionTrace } from './telemetry'

export interface Runtime {
  readonly t: Telemetry
  readonly buffer: RingBuffer
}

const storage = (): BufferStorage => {
  try {
    return typeof indexedDB === 'undefined' ? memoryStorage() : indexedDbStorage()
  } catch {
    return memoryStorage()
  }
}

const decodeItem = Schema.decodeUnknownResult(TelemetryItem)

export const createRuntime = (): Runtime => {
  const buffer = createRingBuffer({ storage: storage() })
  const { sinks } = selectSinks(parseSinkList(telemetrySinks), {
    noop: noopSink,
    console: () => consoleSink(),
    beacon: () =>
      consentGate(
        beaconSink({
          appVersion,
          headers: { [requestHeader]: '1' },
          session: sessionTrace,
          online: () => navigator.onLine,
          allowed: reportsAllowed,
          validate: (item) => Result.isSuccess(decodeItem(item, { onExcessProperty: 'error' })),
          onDrop: (reason, count) =>
            buffer.add({
              at: Math.floor(Date.now() / 60_000) * 60_000,
              kind: 'event',
              name: 'telemetry_dropped',
              attrs: { reason, count: countLabel(count) },
            }),
        }),
        reportsAllowed,
      ),
  })
  const t = createTelemetry({ release: appBuild, sinks: [bufferSink(buffer), ...sinks] })
  // Queued events go out when the page is hidden (`keepalive` on the request).
  return { t, buffer }
}

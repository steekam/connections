/**
 * Buckets, so no exact value is ever kept. With five pilot families a precise duration or count
 * can point to one family. Sinks receive the label and the bucket's upper bound, nothing finer.
 */

const durationEdges = [50, 100, 250, 500, 1000, 2500, 5000, 10_000] as const
const durationLabels = [
  'lt50ms',
  'lt100ms',
  'lt250ms',
  'lt500ms',
  'lt1s',
  'lt2500ms',
  'lt5s',
  'lt10s',
  'gte10s',
] as const
export type DurationLabel = (typeof durationLabels)[number]

/** The value `durationBucket` returns for anything at or above 10 s. */
export const DURATION_CEILING_MS = 30_000
export const durationBucketValues = [...durationEdges, DURATION_CEILING_MS] as const
export type DurationBucket = (typeof durationBucketValues)[number]

const index = (value: number, edges: readonly number[]): number => {
  const n = Number.isFinite(value) && value > 0 ? value : 0
  const i = edges.findIndex((edge) => n < edge)
  return i === -1 ? edges.length : i
}

/** The upper bound of the bucket `ms` falls in. */
export const durationBucket = (ms: number): DurationBucket =>
  durationBucketValues[index(ms, durationEdges)]!

export const durationLabel = (ms: number): DurationLabel =>
  durationLabels[index(ms, durationEdges)]!

const sizeEdges = [1024, 10 * 1024, 100 * 1024, 1024 * 1024, 10 * 1024 * 1024] as const
export const sizeLabels = ['lt1kb', 'lt10kb', 'lt100kb', 'lt1mb', 'lt10mb', 'gte10mb'] as const
export type SizeLabel = (typeof sizeLabels)[number]
export const sizeLabel = (bytes: number): SizeLabel => sizeLabels[index(bytes, sizeEdges)]!

const countEdges = [1, 11, 101] as const
export const countLabels = ['0', '1-10', '11-100', '100+'] as const
export type CountLabel = (typeof countLabels)[number]
export const countLabel = (n: number): CountLabel => countLabels[index(n, countEdges)]!

export const durationLabelValues: readonly string[] = durationLabels

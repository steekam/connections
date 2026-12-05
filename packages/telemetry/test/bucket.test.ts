import { expect, test } from 'vitest'
import {
  countLabel,
  DURATION_CEILING_MS,
  durationBucket,
  durationLabel,
  sizeLabel,
} from '../src/bucket'

test.each([
  [0, 50, 'lt50ms'],
  [49.9, 50, 'lt50ms'],
  [50, 100, 'lt100ms'],
  [249, 250, 'lt250ms'],
  [999, 1000, 'lt1s'],
  [1000, 2500, 'lt2500ms'],
  [4999, 5000, 'lt5s'],
  [9999, 10_000, 'lt10s'],
  [10_000, DURATION_CEILING_MS, 'gte10s'],
  [10_000_000, DURATION_CEILING_MS, 'gte10s'],
  [-5, 50, 'lt50ms'],
  [Number.NaN, 50, 'lt50ms'],
])('%d ms falls in bucket %d (%s)', (ms, bucket, label) => {
  expect(durationBucket(ms)).toBe(bucket)
  expect(durationLabel(ms)).toBe(label)
})

test.each([
  [0, 'lt1kb'],
  [1023, 'lt1kb'],
  [1024, 'lt10kb'],
  [50_000, 'lt100kb'],
  [500_000, 'lt1mb'],
  [5_000_000, 'lt10mb'],
  [50_000_000, 'gte10mb'],
])('%d bytes is %s', (bytes, label) => expect(sizeLabel(bytes)).toBe(label))

test.each([
  [0, '0'],
  [1, '1-10'],
  [10, '1-10'],
  [11, '11-100'],
  [100, '11-100'],
  [101, '100+'],
])('%d is counted as %s', (n, label) => expect(countLabel(n)).toBe(label))

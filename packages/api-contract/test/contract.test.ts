import { Result, Schema } from 'effect'
import { HttpApi } from 'effect/http-api'
import { describe, expect, test } from 'vitest'
import { Api, Bytes, isPadmeSize, padme, TreeId } from '../src/index'

describe('padme', () => {
  test('matches published values', () => {
    expect([0, 1, 2, 3, 9, 100, 1000, 1023, 1025, 10_000].map(padme)).toEqual([
      0, 1, 2, 3, 10, 104, 1024, 1024, 1088, 10_240,
    ])
  })

  test('is idempotent, never shrinks and adds at most 12%', () => {
    for (let n = 2; n < 200_000; n += 97) {
      const p = padme(n)
      expect(p).toBeGreaterThanOrEqual(n)
      expect(padme(p)).toBe(p)
      expect(isPadmeSize(p)).toBe(true)
      expect((p - n) / n).toBeLessThan(0.12)
    }
  })
})

describe('schemas', () => {
  test('ids are 26-character Crockford base32', () => {
    const decode = Schema.decodeUnknownResult(TreeId)
    expect(Result.isSuccess(decode('01JDZ8Q9X3M4N5P6R7S8T9V0WX'))).toBe(true)
    expect(Result.isFailure(decode('01jdz8q9x3m4n5p6r7s8t9v0wx'))).toBe(true)
    expect(Result.isFailure(decode('01JDZ8Q9X3M4N5P6R7S8T9V0WI'))).toBe(true)
  })

  test('bytes decode from base64url and check their length', () => {
    const decode = Schema.decodeUnknownResult(Bytes(3, 3))
    expect(Result.getOrThrow(decode('AQID'))).toEqual(new Uint8Array([1, 2, 3]))
    expect(Result.isFailure(decode('AQIDBA'))).toBe(true)
  })
})

test('every endpoint path lives under /api', () => {
  const paths: Array<string> = []
  HttpApi.reflect(Api, {
    onGroup: () => {},
    onEndpoint: ({ endpoint }) => {
      paths.push(endpoint.path)
    },
  })
  expect(paths.length).toBeGreaterThan(30)
  for (const path of paths) expect(path.startsWith('/api/')).toBe(true)
})

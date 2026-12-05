import { describe, expect, test } from 'vitest'
import { errorTypeOf, fingerprint, parseFrames } from '../src/fingerprint'

describe('fingerprint', () => {
  const frames = [
    'assets/index-Ab12CdEf.js:1:2034',
    'assets/family-Zz99Yy88.js:7:120',
    'assets/ui-Qq11Ww22.js:3:4',
  ]

  test('is stable: the same error gives the same fingerprint every time', () => {
    expect(fingerprint('TypeError', frames)).toBe(fingerprint('TypeError', [...frames]))
    expect(fingerprint('TypeError', frames)).toMatch(/^[0-9a-f]{8}$/)
  })

  test('ignores the bundler content hash in file names', () => {
    const rebuilt = frames.map((f) => f.replace(/-[A-Za-z0-9]{8}\.js/, '-Zzzzzzzz.js'))
    expect(fingerprint('TypeError', rebuilt)).toBe(fingerprint('TypeError', frames))
  })

  test('uses only the top three frames', () => {
    expect(fingerprint('TypeError', [...frames, 'assets/other-Aaaaaaaa.js:9:9'])).toBe(
      fingerprint('TypeError', frames),
    )
  })

  test('differs by type and by place', () => {
    const base = fingerprint('TypeError', frames)
    expect(fingerprint('RangeError', frames)).not.toBe(base)
    expect(
      fingerprint('TypeError', ['assets/index-Ab12CdEf.js:1:2035', ...frames.slice(1)]),
    ).not.toBe(base)
  })

  test('is pinned, so a change to the algorithm is a deliberate one', () => {
    expect(fingerprint('TypeError', frames)).toBe('4b7832d5')
  })
})

describe('parseFrames', () => {
  const origin = 'https://app.tawi.example'
  const stack = [
    'TypeError: Amina Wanjiru is undefined',
    `    at open (${origin}/assets/index-Ab12CdEf.js:1:2034)`,
    `    at https://elsewhere.example/assets/evil.js:5:5`,
    `    at ${origin}/assets/family-Zz99Yy88.js:7:120`,
  ].join('\n')

  test('keeps own frames and never the message', () => {
    expect(parseFrames(stack, origin)).toEqual([
      'assets/index-Ab12CdEf.js:1:2034',
      'assets/family-Zz99Yy88.js:7:120',
    ])
  })

  test('without an origin it reads bare file names (a Worker)', () => {
    expect(parseFrames('Error: x\n    at fn (index.js:123:45)\n    at node:internal:1:1')).toEqual([
      'index.js:123:45',
    ])
  })

  test('gives nothing for a missing stack, and stops at five', () => {
    expect(parseFrames(undefined)).toEqual([])
    const long = Array.from({ length: 9 }, (_, i) => `at a (x${i}.js:1:1)`).join('\n')
    expect(parseFrames(long)).toHaveLength(5)
  })
})

test('error types come from a fixed list, never from the message', () => {
  expect(errorTypeOf(new TypeError('Amina'))).toBe('TypeError')
  expect(errorTypeOf({ name: 'AminaError' })).toBe('Other')
  expect(errorTypeOf(null)).toBe('Other')
  expect(errorTypeOf('boom')).toBe('Other')
})

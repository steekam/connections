import { expect, test } from 'vitest'
import { originalPosition, resolveFrames, type SourceMap } from '../src/sourcemap'

// Generated line 1: columns 0 and 10 map to src/a.ts 1:0 and 3:4 ("open"); line 2 column 0 to src/b.ts 10:2.
//   "AAAA"        gen col 0, src 0, line 0, col 0
//   "UAEI,AAAMA"  see below
const map: SourceMap = {
  sources: ['../src/a.ts', '../src/b.ts'],
  names: ['open'],
  // line 1: [0,0,0,0] [10,0,2,4,0]   line 2: [0,1,7,2] (columns carry over: 4 + 2)
  mappings: 'AAAA,UAEIA;ACOE',
}

test('finds the nearest earlier mapping on the line', () => {
  expect(originalPosition(map, 1, 3)).toEqual({ source: '../src/a.ts', line: 1, column: 0 })
  expect(originalPosition(map, 1, 12)).toEqual({
    source: '../src/a.ts',
    line: 3,
    column: 4,
    name: 'open',
  })
})

test('state carries over from earlier lines', () => {
  expect(originalPosition(map, 2, 0)).toMatchObject({ source: '../src/b.ts', line: 10, column: 6 })
})

test('a position outside the map is undefined', () => {
  expect(originalPosition(map, 9, 0)).toBeUndefined()
})

test('resolves frames to readable source places and leaves unknown ones alone', () => {
  const resolved = resolveFrames(
    ['assets/index-Ab12.js:1:12', 'assets/other-Cd34.js:5:5', 'garbage'],
    (file) => (file === 'assets/index-Ab12.js' ? map : undefined),
  )
  expect(resolved).toEqual(['src/a.ts:3:4 (open)', 'assets/other-Cd34.js:5:5', 'garbage'])
})

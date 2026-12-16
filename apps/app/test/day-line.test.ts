import { expect, test } from 'vitest'
import { dayLine } from '../src/data/format'

test('a day is written with its year and month spelled out', () => {
  expect(dayLine(new Date(2026, 11, 9).getTime())).toBe('9 December 2026')
  expect(dayLine(new Date(2026, 0, 31, 23, 30).toISOString())).toBe('31 January 2026')
})

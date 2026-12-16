import { expect, test } from 'vitest'
import { sharingWording } from '../src/state/save-status'

test('Home says who can open the family', () => {
  expect(sharingWording(1)).toBe('only you can open it')
  expect(sharingWording(2)).toBe('shared with 1 other')
  expect(sharingWording(3)).toBe('shared with 2 others')
})

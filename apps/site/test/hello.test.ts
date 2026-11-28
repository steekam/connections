import { expect, test } from 'vitest'
import { hello } from '../src/hello'

test('hello', () => {
  expect(hello()).toBe('hello from @connections/site')
})

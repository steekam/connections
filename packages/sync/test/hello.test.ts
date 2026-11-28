import { expect, test } from 'vitest'
import * as Y from 'yjs'
import { hello } from '../src/index'

test('hello', () => {
  expect(hello()).toBe('hello from @connections/sync')
})

test('yjs is installed and merges updates', () => {
  const a = new Y.Doc()
  const b = new Y.Doc()
  a.getMap('people').set('p1', 'synthetic')
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a))
  expect(b.getMap('people').get('p1')).toBe('synthetic')
})

import { beforeAll, expect, test } from 'vitest'
import { openRemoteRef, refKeysOf, sealRemoteRef } from '../src/same-as-ref'
import { init } from '../src/sodium'
import { generateTreeKey, keyringOf } from '../src/tree-keys'

const X = 'X'.repeat(26)
const Y = 'Y'.repeat(26)
const P = 'P'.repeat(26)

beforeAll(async () => {
  await init()
})

test('members who can read the other tree open the ref; others cannot', () => {
  const ringY = keyringOf(generateTreeKey(Y))
  const sealed = sealRemoteRef(ringY, { treeId: Y, personId: P }, X)
  expect(openRemoteRef(refKeysOf(ringY), sealed, X)).toEqual({ treeId: Y, personId: P })
  const stranger = refKeysOf(keyringOf(generateTreeKey(Y)))
  expect(openRemoteRef(stranger, sealed, X)).toBeUndefined()
})

test('a ref sealed for one tree does not open as another tree’s', () => {
  const ringY = keyringOf(generateTreeKey(Y))
  const sealed = sealRemoteRef(ringY, { treeId: Y, personId: P }, X)
  expect(openRemoteRef(refKeysOf(ringY), sealed, 'Z'.repeat(26))).toBeUndefined()
})

test('two refs to the same person look different', () => {
  const ringY = keyringOf(generateTreeKey(Y))
  const a = sealRemoteRef(ringY, { treeId: Y, personId: P }, X)
  const b = sealRemoteRef(ringY, { treeId: Y, personId: P }, X)
  expect(a).not.toEqual(b)
})

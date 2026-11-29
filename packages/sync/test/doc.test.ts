import { addPerson, createPerson, emptyTree, personName } from '@tawi/domain'
import { FIXTURE_ACCOUNT, FIXTURE_INSTANT } from '@tawi/domain/fixtures'
import { expect, test } from 'vitest'
import {
  createTreeDoc,
  encodeDoc,
  mergeIntoDoc,
  openDoc,
  readTree,
  writeTreeChange,
} from '../src/index'

const named = (given: string) =>
  createPerson({
    names: [personName({ given })],
    createdBy: FIXTURE_ACCOUNT,
    createdAt: FIXTURE_INSTANT,
  })

test('a stored document reopens, and two copies merge without losing either change', () => {
  const doc = createTreeDoc(emptyTree('Family'))
  const copy = openDoc(encodeDoc(doc))
  const before = readTree(doc).state
  for (const [target, name] of [
    [doc, 'Akoth'],
    [copy, 'Anyango'],
  ] as const) {
    const added = addPerson(before, named(name))
    if (!added.ok) throw new Error('refused')
    writeTreeChange(target, before, added.value)
  }
  mergeIntoDoc(doc, encodeDoc(copy))
  mergeIntoDoc(doc, encodeDoc(copy))
  expect(Object.keys(readTree(openDoc(encodeDoc(doc))).state.persons)).toHaveLength(2)
})

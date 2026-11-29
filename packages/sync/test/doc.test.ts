import { addPerson, createPerson, emptyTree, personName } from '@tawi/domain'
import { FIXTURE_ACCOUNT, FIXTURE_INSTANT } from '@tawi/domain/fixtures'
import { expect, test } from 'vitest'
import {
  createTreeDocs,
  encodeDoc,
  mergeIntoDoc,
  onLocalUpdate,
  openTreeDocs,
  readTree,
  writeTreeChange,
} from '../src/index'

const named = (given: string) =>
  createPerson({
    names: [personName({ given })],
    createdBy: FIXTURE_ACCOUNT,
    createdAt: FIXTURE_INSTANT,
  })

test('stored documents reopen, and two copies merge without losing either change', () => {
  const docs = createTreeDocs(emptyTree('Family'))
  const stored = { main: [encodeDoc(docs.main)], details: [encodeDoc(docs.details!)] }
  const copy = openTreeDocs(stored)
  const before = readTree(docs).state
  for (const [target, name] of [
    [docs, 'Akoth'],
    [copy, 'Anyango'],
  ] as const) {
    const added = addPerson(before, named(name))
    if (!added.ok) throw new Error('refused')
    writeTreeChange(target, before, added.value)
  }
  mergeIntoDoc(docs.main, encodeDoc(copy.main))
  mergeIntoDoc(docs.main, encodeDoc(copy.main))
  expect(Object.keys(readTree(docs).state.persons)).toHaveLength(2)
})

test('the stored state plus the local updates reopens the tree', () => {
  const docs = createTreeDocs(emptyTree('Family'))
  const stored = { main: [encodeDoc(docs.main)], details: [encodeDoc(docs.details!)] }
  const stop = onLocalUpdate(docs, (name, update) => stored[name].push(update))
  const before = readTree(docs).state
  const added = addPerson(before, named('Akoth'))
  if (!added.ok) throw new Error('refused')
  writeTreeChange(docs, before, added.value)
  stop()
  // The person's birth is unknown, so nothing restricted was written.
  expect([stored.main.length, stored.details.length]).toEqual([2, 1])
  expect(readTree(openTreeDocs(stored)).state).toEqual(added.value)
})

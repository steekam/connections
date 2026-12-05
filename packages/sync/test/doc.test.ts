import { addPerson, createPerson, emptyTree, personName } from '@tawi/domain'
import { FIXTURE_ACCOUNT, FIXTURE_INSTANT } from '@tawi/domain/fixtures'
import { Result } from 'effect'
import { expect, test } from 'vitest'
import {
  carryOver,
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
    const next = Result.getOrThrow(addPerson(before, named(name)))
    writeTreeChange(target, before, next)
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
  const next = Result.getOrThrow(addPerson(before, named('Akoth')))
  writeTreeChange(docs, before, next)
  stop()
  // The person's birth is unknown, so nothing restricted was written.
  expect([stored.main.length, stored.details.length]).toEqual([2, 1])
  expect(readTree(openTreeDocs(stored)).state).toEqual(next)
})

test('what was typed after a first upload is carried into the documents the engine opened', () => {
  const phone = createTreeDocs(emptyTree('Family'))
  // The engine opens from what was uploaded, which is the phone's state at that moment.
  const engine = openTreeDocs({
    main: [encodeDoc(phone.main)],
    details: [encodeDoc(phone.details!)],
  })
  const before = readTree(phone).state
  writeTreeChange(phone, before, Result.getOrThrow(addPerson(before, named('Akoth'))))

  const sent: string[] = []
  const stop = onLocalUpdate(engine, (name) => sent.push(name))
  expect(carryOver(phone, engine)).toBe(true)
  stop()

  expect(Object.keys(readTree(engine).state.persons)).toHaveLength(1)
  // It counts as this device's own change, so the engine sends it.
  expect(sent).toContain('main')
  // Nothing is left to carry.
  expect(carryOver(phone, engine)).toBe(false)
})

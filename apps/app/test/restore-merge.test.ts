import {
  addPerson,
  createPerson,
  emptyTree,
  personName,
  type PersonId,
  type TreeState,
} from '@tawi/domain'
import { FIXTURE_ACCOUNT, FIXTURE_INSTANT } from '@tawi/domain/fixtures'
import { createTreeDocs, readTree, writeTreeChange } from '@tawi/sync'
import { Result } from 'effect'
import { expect, test } from 'vitest'
import { addMissing, missingPeople } from '../src/data/restore-merge'

const stamp = { createdBy: FIXTURE_ACCOUNT, createdAt: FIXTURE_INSTANT }
const named = (given: string) => createPerson({ names: [personName({ given })], ...stamp })
const plus = (state: TreeState, given: string): [TreeState, PersonId] => {
  const person = named(given)
  const next = addPerson(state, person)
  if (Result.isFailure(next)) throw new Error('could not add')
  return [next.success, person.id]
}
const names = (state: TreeState) =>
  Object.values(state.persons)
    .filter((p) => !p.removed)
    .map((p) => Object.values(p.names)[0]!.parts[0]!.value)
    .sort()

test('a backup adds only the people the shared tree lacks', () => {
  const [base] = plus(emptyTree('Family'), 'Akoth')
  const [backup] = plus(base, 'Otieno')
  const [shared] = plus(base, 'Wanjiru')
  expect(missingPeople(shared, backup)).toBe(1)
  expect(names(addMissing(shared, backup))).toEqual(['Akoth', 'Otieno', 'Wanjiru'])
  expect(addMissing(shared, shared)).toEqual(shared)
})

test('the shared tree wins: a removal or edit made there is not undone by the backup', () => {
  const [base, akoth] = plus(emptyTree('Family'), 'Akoth')
  const removed = {
    ...base,
    persons: {
      ...base.persons,
      [akoth]: { ...base.persons[akoth]!, removed: { by: FIXTURE_ACCOUNT, at: FIXTURE_INSTANT } },
    },
  }
  const merged = addMissing(removed, base)
  expect(merged.persons[akoth]!.removed).toBeDefined()
  expect(merged.meta).toEqual(removed.meta)
  expect(missingPeople(removed, base)).toBe(0)
})

test('what a backup adds is written as an ordinary change to the shared documents', () => {
  const [base] = plus(emptyTree('Family'), 'Akoth')
  const [backup] = plus(base, 'Otieno')
  const docs = createTreeDocs(base)
  const before = readTree(docs).state
  const written = writeTreeChange(docs, before, addMissing(before, backup))
  expect(Result.isSuccess(written)).toBe(true)
  expect(names(readTree(docs).state)).toEqual(['Akoth', 'Otieno'])
})

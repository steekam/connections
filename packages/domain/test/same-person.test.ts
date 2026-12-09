/** "Is this the same person?" at review: what the keeper's answer does to the tree. */
import { describe, expect, test } from 'vitest'
import {
  addPerson,
  addPartner,
  addChild,
  createUnion,
  displayName,
  exactDate,
  foldInbox,
  heldBack,
  parentLink,
  reviewSuggestion,
  suggestionFromAnswer,
  type PersonId,
  type Suggestion,
  type SuggestionId,
  type TreeState,
} from '../src/index'
import { at, by, ids, person, tree, unwrap } from './helpers'

const mary = person('Mary')
const joseph = person('Joseph Kamau', { birth: exactDate(1940) })

const answered = (answer: unknown) =>
  unwrap(
    suggestionFromAnswer(
      answer,
      {
        id: '07000000000000000000000007' as SuggestionId,
        proposedBy: by,
        proposerRole: 'owner',
        createdAt: at,
        anchorId: mary.id,
      },
      ids,
    ),
  )

const idIn = (suggestion: Suggestion, name: string): PersonId => {
  for (const change of suggestion.changes) {
    if (change.op !== 'addPerson') continue
    if (displayName({ ...change.draft, createdBy: by, createdAt: at }) === name)
      return change.draft.id
  }
  throw new Error(`nobody called ${name}`)
}

/** Accepts everything, saying which suggested people are already in the tree. */
const accept = (before: TreeState, suggestion: Suggestion, same?: Map<PersonId, PersonId>) => {
  const view = foldInbox([{ item: suggestion, signer: by }], () => 'owner').get(suggestion.id)!
  return unwrap(
    reviewSuggestion(before, view, {
      reviewer: by,
      reviewerRole: 'owner',
      at,
      accept: suggestion.changes.map((_, index) => index),
      ...(same ? { same } : {}),
    }),
  )
}

const nameIn = (state: TreeState, id: PersonId) =>
  id === joseph.id ? 'old Joseph Kamau' : displayName(state.persons[id]!)

const people = (state: TreeState) =>
  Object.values(state.persons)
    .map((p) => nameIn(state, p.id))
    .sort()

const marriages = (state: TreeState) =>
  Object.values(state.unions)
    .map((u) => `${nameIn(state, u.partnerA)} + ${nameIn(state, u.partnerB)}`)
    .sort()

const parentage = (state: TreeState) =>
  Object.values(state.parentLinks)
    .map((link) => {
      const union = link.unionId ? state.unions[link.unionId]! : undefined
      const house = union
        ? ` (house of ${nameIn(state, union.partnerA)} + ${nameIn(state, union.partnerB)})`
        : ''
      return `${nameIn(state, link.childId)} of ${nameIn(state, link.parentId)}${house}`
    })
    .sort()

// Mary's relative names Mary's father, his wife and Mary's sister Grace.
const answer = {
  from: 'Njeri',
  people: [
    { key: 'p1', name: 'Joseph Kamau', born: '1940' },
    { key: 'p2', name: 'Wanjiru' },
    { key: 'p3', name: 'Grace' },
  ],
  unions: [{ partners: ['p1', 'p2'] }],
  children: [{ child: 'p3', parents: ['p1', 'p2'] }],
}

const withBoth = unwrap(addPerson(unwrap(addPerson(tree(), mary)), joseph))

describe('a submitted Joseph Kamau, born 1940, when one is already in the tree', () => {
  test('“same” adds no second Joseph, and his wife and child hang from the one there', () => {
    const suggestion = answered(answer)
    const same = new Map([[idIn(suggestion, 'Joseph Kamau'), joseph.id]])
    const { state, review, failed } = accept(withBoth, suggestion, same)
    expect(people(state)).toEqual(['Grace', 'Mary', 'Wanjiru', 'old Joseph Kamau'])
    expect(marriages(state)).toEqual(['old Joseph Kamau + Wanjiru'])
    expect(parentage(state)).toEqual([
      'Grace of Wanjiru (house of old Joseph Kamau + Wanjiru)',
      'Grace of old Joseph Kamau (house of old Joseph Kamau + Wanjiru)',
    ])
    expect(state.persons[joseph.id]).toEqual(joseph)
    expect(failed).toEqual([])
    expect(review.outcome).toBe('applied')
  })

  test('“different” adds a second Joseph, and the child is his', () => {
    const { state, failed } = accept(withBoth, answered(answer))
    expect(people(state)).toEqual(['Grace', 'Joseph Kamau', 'Mary', 'Wanjiru', 'old Joseph Kamau'])
    expect(marriages(state)).toEqual(['Joseph Kamau + Wanjiru'])
    expect(parentage(state)).toEqual([
      'Grace of Joseph Kamau (house of Joseph Kamau + Wanjiru)',
      'Grace of Wanjiru (house of Joseph Kamau + Wanjiru)',
    ])
    expect(failed).toEqual([])
  })
})

describe('when the marriage and the child are in the tree already', () => {
  // Joseph and Wanjiru are married, with Peter. The answer names all three again, and Grace.
  const wanjiru = person('Wanjiru')
  const peter = person('Peter')
  const house = createUnion(joseph.id, wanjiru.id, { id: ids.next('union') })
  const before = unwrap(
    addChild(
      unwrap(addPartner(withBoth, wanjiru, house)),
      peter,
      [joseph, wanjiru].map((parent) =>
        parentLink(peter.id, parent.id, { id: ids.next('parentLink'), unionId: house.id }),
      ),
    ),
  )
  const suggestion = answered({
    ...answer,
    people: [...answer.people, { key: 'p4', name: 'Peter' }],
    children: [...answer.children, { child: 'p4', parents: ['p1', 'p2'] }],
  })
  const same = new Map([
    [idIn(suggestion, 'Joseph Kamau'), joseph.id],
    [idIn(suggestion, 'Wanjiru'), wanjiru.id],
    [idIn(suggestion, 'Peter'), peter.id],
  ])

  test('nothing is added twice, and the new child joins their house', () => {
    const { state, review, failed } = accept(before, suggestion, same)
    expect(people(state)).toEqual(['Grace', 'Mary', 'Peter', 'Wanjiru', 'old Joseph Kamau'])
    expect(marriages(state)).toEqual(['old Joseph Kamau + Wanjiru'])
    expect(parentage(state)).toEqual([
      'Grace of Wanjiru (house of old Joseph Kamau + Wanjiru)',
      'Grace of old Joseph Kamau (house of old Joseph Kamau + Wanjiru)',
      'Peter of Wanjiru (house of old Joseph Kamau + Wanjiru)',
      'Peter of old Joseph Kamau (house of old Joseph Kamau + Wanjiru)',
    ])
    expect(failed).toEqual([])
    expect(review.outcome).toBe('applied')
  })
})

test('someone already in the tree is not held back with a parent who is left out', () => {
  const suggestion = answered(answer)
  const wanjiru = idIn(suggestion, 'Wanjiru')
  const grace = idIn(suggestion, 'Grace')
  expect([...heldBack(suggestion.changes, new Set([wanjiru])).keys()]).toEqual([grace])
  const same = new Map([[grace, mary.id]])
  expect([...heldBack(suggestion.changes, new Set([wanjiru]), same).keys()]).toEqual([])
})

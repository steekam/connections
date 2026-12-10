import {
  addChildOf,
  addParentLink,
  addPartner,
  addPerson,
  aboutDate,
  createPerson,
  createUnion,
  displayName,
  emptyTree,
  exactDate,
  parentLink,
  personName,
  randomIds,
  suggestionFromAnswer,
  type Person,
  type PersonId,
  type Sex,
  type SuggestionId,
  type TreeState,
} from '@tawi/domain'
import { FIXTURE_ACCOUNT, FIXTURE_INSTANT } from '@tawi/domain/fixtures'
import { createSearchIndex } from '@tawi/search'
import { Result } from 'effect'
import { expect, test } from 'vitest'
import { findSuggestedTwins, findTwins } from '../src/data/duplicates'

const stamp = { createdBy: FIXTURE_ACCOUNT, createdAt: FIXTURE_INSTANT }
const named = (
  given: string,
  family?: string,
  extra: Partial<{ sex: Sex; birth: ReturnType<typeof exactDate> }> = {},
) =>
  createPerson({
    names: [personName({ given, ...(family ? { family } : {}) })],
    ...extra,
    ...stamp,
  })

const unwrap = <T>(result: Result.Result<T, unknown>): T => {
  if (Result.isFailure(result)) throw new Error(JSON.stringify(result.failure))
  return result.success
}

const familyOf = (...people: Person[]): TreeState =>
  people.reduce((state, person) => unwrap(addPerson(state, person)), emptyTree('Test'))

/** The same question the finder worker answers in the app. */
const searcher = (state: TreeState) => {
  const index = createSearchIndex()
  index.setTree('t' as never, state)
  return (query: string) => index.search(query)
}

const adding = (state: TreeState, person: Person, parent?: PersonId): TreeState =>
  unwrap(
    parent
      ? addChildOf(state, parent, { child: person, type: 'biological' }, randomIds)
      : addPerson(state, person),
  )

test('a similar name with overlapping years is offered', async () => {
  const wanjiru = named('Wanjiru', 'Kamau', { birth: exactDate(1950) })
  const before = familyOf(wanjiru, named('Otieno', 'Ochieng', { birth: exactDate(1950) }))
  const fresh = named('Wanjiru', 'Kamau', { birth: aboutDate(1952) })
  const twins = await findTwins(before, adding(before, fresh), searcher(before))
  expect(twins).toEqual([{ newId: fresh.id, existingId: wanjiru.id }])
})

test('a spelling variant is offered, a different name is not', async () => {
  const njeri = named('Njeri', undefined, { birth: exactDate(1960) })
  const before = familyOf(njeri)
  const variant = named('Njeeri', undefined, { birth: exactDate(1960) })
  expect(await findTwins(before, adding(before, variant), searcher(before))).toHaveLength(1)
  const other = named('Baraka', undefined, { birth: exactDate(1960) })
  expect(await findTwins(before, adding(before, other), searcher(before))).toEqual([])
})

test('the same name 40 years apart is another person, and unknown years do not count', async () => {
  const old = named('Otieno', undefined, { birth: exactDate(1920) })
  const before = familyOf(old)
  const grandson = named('Otieno', undefined, { birth: exactDate(1990) })
  expect(await findTwins(before, adding(before, grandson), searcher(before))).toEqual([])
  const undated = named('Otieno')
  expect(await findTwins(before, adding(before, undated), searcher(before))).toEqual([])
})

test('the same name under the same parent is offered even with no years', async () => {
  const mother = named('Akoth', undefined, { sex: 'female' })
  const first = named('Atieno')
  const before = adding(familyOf(mother), first, mother.id)
  const second = named('Atieno')
  const after = adding(before, second, mother.id)
  expect(await findTwins(before, after, searcher(before))).toEqual([
    { newId: second.id, existingId: first.id },
  ])
  // Under another parent, with no years, there is nothing to go on.
  const aunt = named('Awino', undefined, { sex: 'female' })
  const apart = adding(unwrap(addPerson(before, aunt)), second, aunt.id)
  expect(
    await findTwins(
      unwrap(addPerson(before, aunt)),
      apart,
      searcher(unwrap(addPerson(before, aunt))),
    ),
  ).toEqual([])
})

test('different family names, or different sexes, are not offered', async () => {
  const man = named('Kamau', 'Mwangi', { sex: 'male', birth: exactDate(1950) })
  const before = familyOf(man)
  const otherFamily = named('Kamau', 'Njoroge', { sex: 'male', birth: exactDate(1950) })
  expect(await findTwins(before, adding(before, otherFamily), searcher(before))).toEqual([])
  const woman = named('Kamau', 'Mwangi', { sex: 'female', birth: exactDate(1950) })
  expect(await findTwins(before, adding(before, woman), searcher(before))).toEqual([])
})

test('a relative’s Joseph Kamau born 1940 is offered against the one in the family', async () => {
  const mary = named('Mary')
  const joseph = named('Joseph', 'Kamau', { birth: exactDate(1940) })
  const before = familyOf(mary, joseph)
  const suggestion = unwrap(
    suggestionFromAnswer(
      {
        from: 'Njeri',
        people: [
          { key: 'p1', name: 'Joseph Kamau', born: '1940' },
          { key: 'p2', name: 'Grace Kamau' },
        ],
        children: [{ child: 'p2', parents: ['p1'] }],
      },
      {
        id: '07000000000000000000000007' as SuggestionId,
        proposedBy: FIXTURE_ACCOUNT,
        proposerRole: 'owner',
        createdAt: FIXTURE_INSTANT,
        anchorId: mary.id,
      },
    ),
  )
  const [first] = suggestion.changes
  if (first?.op !== 'addPerson') throw new Error('Joseph comes first')
  expect(await findSuggestedTwins(before, suggestion, searcher(before))).toEqual([
    { newId: first.draft.id, existingId: joseph.id },
  ])
})

/** What a relative's answer about `anchor` would be asked about, as [submitted name, existing id]. */
const asked = async (
  before: TreeState,
  anchor: Person,
  answer: Record<string, unknown>,
): Promise<[string, PersonId][]> => {
  const suggestion = unwrap(
    suggestionFromAnswer(
      { from: 'Mary', ...answer },
      {
        id: '07000000000000000000000007' as SuggestionId,
        proposedBy: FIXTURE_ACCOUNT,
        proposerRole: 'owner',
        createdAt: FIXTURE_INSTANT,
        anchorId: anchor.id,
      },
    ),
  )
  const twins = await findSuggestedTwins(before, suggestion, searcher(before))
  return twins.map(({ newId, existingId }) => {
    const change = suggestion.changes.find((c) => c.op === 'addPerson' && c.draft.id === newId)
    if (change?.op !== 'addPerson') throw new Error('every question is about a submitted person')
    return [
      displayName({ ...change.draft, createdBy: FIXTURE_ACCOUNT, createdAt: FIXTURE_INSTANT }),
      existingId,
    ]
  })
}

test('an undated wife who is already the wife is asked about', async () => {
  const kamau = named('Kamau', 'Mwangi', { sex: 'male' })
  const wanjiru = named('Wanjiru', 'Mwangi', { sex: 'female' })
  const before = unwrap(
    addPartner(
      familyOf(kamau),
      wanjiru,
      createUnion(kamau.id, wanjiru.id, { id: randomIds.next('union') }),
    ),
  )
  expect(
    await asked(before, kamau, {
      people: [{ key: 'w', name: 'Wanjiru Mwangi' }],
      unions: [{ partners: ['anchor', 'w'] }],
    }),
  ).toEqual([['Wanjiru Mwangi', wanjiru.id]])
})

test('undated parents are asked about, then the sister they share', async () => {
  const mary = named('Mary')
  const peter = named('Peter', undefined, { sex: 'male' })
  const grace = named('Grace', undefined, { sex: 'female' })
  const ann = named('Ann', undefined, { sex: 'female' })
  let before = familyOf(peter, grace)
  for (const child of [mary, ann]) {
    before = adding(before, child, peter.id)
    before = unwrap(
      addParentLink(before, parentLink(child.id, grace.id, { id: randomIds.next('parentLink') })),
    )
  }
  expect(
    await asked(before, mary, {
      people: [
        { key: 'a', name: 'Ann' },
        { key: 'p', name: 'Peter' },
        { key: 'g', name: 'Grace' },
      ],
      children: [
        { child: 'anchor', parents: ['p', 'g'] },
        { child: 'a', parents: ['p', 'g'] },
      ],
    }),
  ).toEqual([
    ['Peter', peter.id],
    ['Grace', grace.id],
    ['Ann', ann.id],
  ])
})

test('an undated namesake who is no relation is not asked about', async () => {
  const kamau = named('Kamau', 'Mwangi', { sex: 'male' })
  const before = familyOf(kamau, named('Wanjiru', 'Mwangi', { sex: 'female' }))
  expect(
    await asked(before, kamau, {
      people: [{ key: 'w', name: 'Wanjiru Mwangi' }],
      unions: [{ partners: ['anchor', 'w'] }],
    }),
  ).toEqual([])
})

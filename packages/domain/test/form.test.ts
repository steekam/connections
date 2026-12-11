import { Result } from 'effect'
import { describe, expect, test } from 'vitest'
import {
  displayName,
  foldInbox,
  proposeSuggestion,
  reviewSuggestion,
  photosInAnswer,
  suggestionFromAnswer,
  addPerson,
  birthDate,
  deathDate,
  isPresumedLiving,
  type AccountId,
  type MemberRole,
  type PersonId,
  type Suggestion,
  type SuggestionId,
  type TreeState,
} from '../src/index'
import { at, by, ids, person, tree, unwrap } from './helpers'

const viewer = ids.next('account')
const roles = new Map<AccountId, MemberRole>([
  [by, 'owner'],
  [viewer, 'viewer'],
])
const roleAt = (account: AccountId) => roles.get(account)
const id = '07000000000000000000000007' as SuggestionId

const joseph = person('Joseph')
const asKeeper = {
  id,
  proposedBy: by,
  proposerRole: 'owner' as const,
  createdAt: at,
  anchorId: joseph.id,
}
const collect = (answer: unknown) => suggestionFromAnswer(answer, asKeeper)

const signed = (...suggestions: Suggestion[]) =>
  suggestions.map((item) => ({ item, signer: item.proposedBy }))

const people = (state: TreeState) => Object.values(state.persons).map((p) => displayName(p))

const review = (suggestion: Suggestion, accept: number[]) => {
  const view = foldInbox(signed(suggestion), roleAt).get(suggestion.id)
  if (!view) throw new Error('no view')
  return unwrap(reviewSuggestion(tree(), view, { reviewer: by, reviewerRole: 'owner', at, accept }))
}

describe('a relative’s answer', () => {
  test('accepted, puts Njeri Kamau in the tree', () => {
    const suggestion = unwrap(collect({ from: 'Njeri Kamau' }))
    expect(suggestion).toMatchObject({ source: 'form', evidence: { name: 'Njeri Kamau' } })
    const result = review(suggestion, [0])
    expect(result.review.outcome).toBe('applied')
    expect(people(result.state)).toEqual(['Njeri Kamau'])
  })

  test('rejected, changes nothing', () => {
    const result = review(unwrap(collect({ from: 'Njeri Kamau' })), [])
    expect(result.review.outcome).toBe('rejected')
    expect(result.state).toEqual(tree())
  })

  test('collected twice, is one suggestion', () => {
    const twice = [
      unwrap(collect({ from: 'Njeri Kamau' })),
      unwrap(collect({ from: 'Njeri Kamau' })),
    ]
    expect([...foldInbox(signed(...twice), roleAt).keys()]).toEqual([id])
  })

  test.each([
    ['nothing', null],
    ['no name', {}],
    ['a blank name', { from: '   ' }],
    ['a number for a name', { from: 7 }],
    ['a name of 61 letters', { from: 'N'.repeat(61) }],
  ])('with %s is refused', (_, answer) => {
    expect(collect(answer)).toMatchObject({ _tag: 'Failure', failure: { code: 'bad-answer' } })
  })

  test('with a name of 60 letters is taken', () => {
    expect(Result.isSuccess(collect({ from: 'N'.repeat(60) }))).toBe(true)
  })
})

describe('what source “form” may do', () => {
  const removal = {
    op: 'removeRecord' as const,
    kind: 'person' as const,
    id: '04000000000000000000000004',
  }
  const forged: Suggestion = {
    type: 'suggestion',
    id,
    source: 'form',
    proposedBy: by,
    createdAt: at,
    changes: [removal],
  }

  test('it cannot propose removing someone', () => {
    const { type: _, ...input } = forged
    expect(proposeSuggestion({ ...input, proposerRole: 'owner' })).toMatchObject({
      _tag: 'Failure',
      failure: { code: 'change-not-allowed', op: 'removeRecord' },
    })
  })

  test('one in the inbox that removes someone is not listed', () => {
    expect(foldInbox(signed(forged), roleAt).size).toBe(0)
  })

  test('a viewer can neither make one nor get one listed', () => {
    expect(
      suggestionFromAnswer(
        { from: 'Njeri Kamau' },
        { ...asKeeper, proposedBy: viewer, proposerRole: 'viewer' },
      ),
    ).toMatchObject({ _tag: 'Failure', failure: { code: 'not-allowed' } })
    const posted = { ...unwrap(collect({ from: 'Njeri Kamau' })), proposedBy: viewer }
    expect(foldInbox(signed(posted), roleAt).size).toBe(0)
  })
})

// Joseph is the person the link was made for. He had two wives; Grace and Peter are Wanjiru's.
const household = {
  from: 'Njeri Kamau',
  people: [
    { key: 'p1', name: 'Wanjiru', sex: 'female' },
    { key: 'p2', name: 'Mary Wairimu', sex: 'female' },
    { key: 'p3', name: 'Grace' },
    { key: 'p4', name: 'Peter' },
  ],
  unions: [
    { partners: ['anchor', 'p1'], rank: 1 },
    { partners: ['anchor', 'p2'], rank: 2 },
  ],
  children: [
    { child: 'p3', parents: ['anchor', 'p1'] },
    { child: 'p4', parents: ['anchor', 'p1'] },
  ],
}

/** Accepts everything in the household's answer except adding the people named. */
const acceptWithout = (...left: string[]) => {
  const suggestion = unwrap(collect(household))
  const before = unwrap(addPerson(tree(), joseph))
  const view = foldInbox(signed(suggestion), roleAt).get(suggestion.id)
  if (!view) throw new Error('no view')
  const accept = suggestion.changes.flatMap((change, index) => {
    if (change.op !== 'addPerson') return [index]
    const name = displayName({ ...change.draft, createdBy: by, createdAt: at })
    return left.includes(name) ? [] : [index]
  })
  return unwrap(reviewSuggestion(before, view, { reviewer: by, reviewerRole: 'owner', at, accept }))
}

const nameIn = (state: TreeState, personId: PersonId) => displayName(state.persons[personId]!)

const marriages = (state: TreeState) =>
  Object.values(state.unions)
    .map((u) => `${nameIn(state, u.partnerA)} + ${nameIn(state, u.partnerB)}, wife ${u.rankForA}`)
    .sort()

/** Each parent link, with the wife whose house it puts the child in. */
const parentage = (state: TreeState) =>
  Object.values(state.parentLinks)
    .map((link) => {
      const house = nameIn(state, state.unions[link.unionId!]!.partnerB)
      return `${nameIn(state, link.childId)} of ${nameIn(state, link.parentId)}, in ${house}’s house`
    })
    .sort()

describe('a household with two wives', () => {
  test('accepted whole, lands with each wife in order and the children in Wanjiru’s house', () => {
    const { state, review, failed } = acceptWithout()
    expect(people(state).sort()).toEqual(['Grace', 'Joseph', 'Mary Wairimu', 'Peter', 'Wanjiru'])
    expect(marriages(state)).toEqual(['Joseph + Mary Wairimu, wife 2', 'Joseph + Wanjiru, wife 1'])
    expect(parentage(state)).toEqual([
      'Grace of Joseph, in Wanjiru’s house',
      'Grace of Wanjiru, in Wanjiru’s house',
      'Peter of Joseph, in Wanjiru’s house',
      'Peter of Wanjiru, in Wanjiru’s house',
    ])
    expect(failed).toEqual([])
    expect(review.outcome).toBe('applied')
  })

  test('without Wanjiru, her children are held back with her', () => {
    const { state, review, failed } = acceptWithout('Wanjiru')
    expect(people(state).sort()).toEqual(['Joseph', 'Mary Wairimu'])
    expect(marriages(state)).toEqual(['Joseph + Mary Wairimu, wife 2'])
    expect(parentage(state)).toEqual([])
    expect(failed).toEqual([])
    expect(review.outcome).toBe('partly-applied')
  })

  test('without Grace, her mother and brother still come in', () => {
    const { state, failed } = acceptWithout('Grace')
    expect(people(state).sort()).toEqual(['Joseph', 'Mary Wairimu', 'Peter', 'Wanjiru'])
    expect(parentage(state)).toEqual([
      'Peter of Joseph, in Wanjiru’s house',
      'Peter of Wanjiru, in Wanjiru’s house',
    ])
    expect(failed).toEqual([])
  })

  const crowd = (count: number) => ({
    from: 'Njeri Kamau',
    people: Array.from({ length: count }, (_, i) => ({ key: `p${i}`, name: `Child ${i}` })),
  })

  test('30 people are taken', () => {
    expect(unwrap(collect(crowd(30))).changes).toHaveLength(30)
  })

  test.each([
    ['31 people', crowd(31)],
    ['a key used twice', { ...crowd(1), people: [...crowd(1).people, ...crowd(1).people] }],
    [
      'someone calling themselves the anchor',
      { ...crowd(0), people: [{ key: 'anchor', name: 'X' }] },
    ],
    ['a marriage to nobody listed', { ...crowd(1), unions: [{ partners: ['anchor', 'p9'] }] }],
    ['a marriage to oneself', { ...crowd(1), unions: [{ partners: ['p0', 'p0'] }] }],
    [
      'a child of someone’s id in the tree',
      { ...crowd(1), children: [{ child: 'p0', parents: [joseph.id] }] },
    ],
    [
      'a child with three parents',
      { ...crowd(3), children: [{ child: 'p0', parents: ['anchor', 'p1', 'p2'] }] },
    ],
  ])('with %s is refused', (_, answer) => {
    expect(collect(answer)).toMatchObject({ _tag: 'Failure', failure: { code: 'bad-answer' } })
  })
})

describe('dates typed in the relative’s own words', () => {
  /** The person Grace as accepted into the tree, with what was typed in her date boxes. */
  const grace = (typed: { born?: string; died?: string }) => {
    const suggestion = unwrap(
      collect({ from: 'Njeri Kamau', people: [{ key: 'p1', name: 'Grace', ...typed }] }),
    )
    return Object.values(review(suggestion, [0]).state.persons)[0]!
  }

  test.each([
    ['about 1975', { kind: 'about', start: { y: 1975 }, calendar: 'gregorian' }],
    ['1948', { kind: 'exact', start: { y: 1948 }, calendar: 'gregorian' }],
    ['March 1960', { kind: 'exact', start: { y: 1960, m: 3 }, calendar: 'gregorian' }],
    [
      'the year of the locusts',
      { kind: 'unknown', calendar: 'gregorian', text: 'the year of the locusts' },
    ],
  ])('born “%s”', (born, expected) => {
    expect(birthDate(grace({ born }))).toEqual(expected)
  })

  test.each([
    [' Around 1975 ', { kind: 'about', start: { y: 1975 }, calendar: 'gregorian' }],
    ['c.1975', { kind: 'about', start: { y: 1975 }, calendar: 'gregorian' }],
    ['12th March, 1960', { kind: 'exact', start: { y: 1960, m: 3, d: 12 }, calendar: 'gregorian' }],
    ['Sept 12 1960', { kind: 'exact', start: { y: 1960, m: 9, d: 12 }, calendar: 'gregorian' }],
    ['about May 1960', { kind: 'about', start: { y: 1960, m: 5 }, calendar: 'gregorian' }],
  ])('also reads “%s”', (born, expected) => {
    expect(birthDate(grace({ born }))).toEqual(expected)
  })

  // A guess would be worse than the words: each of these stays as typed.
  test.each(['31 February 1960', '03/04/1960', 'Marching 1960', '75', 'before the war'])(
    'keeps “%s” as typed',
    (born) => {
      expect(birthDate(grace({ born }))).toEqual({
        kind: 'unknown',
        calendar: 'gregorian',
        text: born,
      })
    },
  )

  test('a death date records that the person has died', () => {
    const died = grace({ born: '1948', died: 'March 1960' })
    expect(deathDate(died)).toEqual({
      kind: 'exact',
      start: { y: 1960, m: 3 },
      calendar: 'gregorian',
    })
    expect(died.lifeStatus).toBe('deceased')
  })

  test('words in “Died” that are no date leave the person living, and reach the keeper', () => {
    const suggestion = unwrap(
      collect({
        from: 'Njeri Kamau',
        people: [{ key: 'p1', name: 'Grace', born: '1990', died: 'still alive' }],
      }),
    )
    const alive = Object.values(review(suggestion, [0]).state.persons)[0]!
    expect(deathDate(alive)).toBeUndefined()
    expect(alive.lifeStatus).toBe('unknown')
    expect(isPresumedLiving(alive, new Date('2026-12-10'))).toBe(true)
    expect(suggestion.evidence?.text).toContain('Grace, died: “still alive”')
  })

  test('boxes left blank record nothing', () => {
    const blank = grace({ born: '  ', died: '' })
    expect(blank.events).toEqual({})
    expect(blank.lifeStatus).toBe('unknown')
  })

  test('a date of 61 letters is refused', () => {
    expect(
      collect({ from: 'Njeri', people: [{ key: 'p1', name: 'Grace', born: 'x'.repeat(61) }] }),
    ).toMatchObject({ _tag: 'Failure', failure: { code: 'bad-answer' } })
  })
})

describe('a note with an answer', () => {
  const noted = (note: string) => collect({ from: 'Njeri Kamau', note })

  test('reaches the suggestion the keeper reviews', () => {
    const suggestion = unwrap(noted(' Grandfather came from Murang’a.\n<b>Ask Aunt Mary.</b> '))
    expect(foldInbox(signed(suggestion), roleAt).get(id)?.suggestion.evidence).toEqual({
      name: 'Njeri Kamau',
      text: 'Grandfather came from Murang’a.\n<b>Ask Aunt Mary.</b>',
    })
  })

  test('left blank, is not carried', () => {
    expect(unwrap(noted('  \n ')).evidence).toEqual({ name: 'Njeri Kamau' })
  })

  test('of 500 letters is taken, of 501 refused', () => {
    expect(unwrap(noted('n'.repeat(500))).evidence?.text).toHaveLength(500)
    expect(noted('n'.repeat(501))).toMatchObject({
      _tag: 'Failure',
      failure: { code: 'bad-answer' },
    })
  })
})

describe('parents, brothers and sisters', () => {
  // Joseph's parents are Kamau and Wambui; Peter is Wambui's too. Kamau had Grace with Njoki.
  const answer = {
    from: 'Njeri Kamau',
    people: [
      { key: 'p1', name: 'Kamau', sex: 'male' },
      { key: 'p2', name: 'Wambui', sex: 'female' },
      { key: 'p3', name: 'Njoki', sex: 'female' },
      { key: 'p4', name: 'Peter' },
      { key: 'p5', name: 'Grace' },
    ],
    unions: [{ partners: ['p1', 'p2'] }, { partners: ['p1', 'p3'] }],
    children: [
      { child: 'anchor', parents: ['p1', 'p2'] },
      { child: 'p4', parents: ['p1', 'p2'] },
      { child: 'p5', parents: ['p1', 'p3'] },
    ],
  }

  test('accepted, put Joseph under his parents beside his brother and half-sister', () => {
    const suggestion = unwrap(collect(answer))
    const view = foldInbox(signed(suggestion), roleAt).get(suggestion.id)!
    const { state, failed } = unwrap(
      reviewSuggestion(unwrap(addPerson(tree(), joseph)), view, {
        reviewer: by,
        reviewerRole: 'owner',
        at,
        accept: suggestion.changes.map((_, index) => index),
      }),
    )
    expect(failed).toEqual([])
    expect(people(state).sort()).toEqual(['Grace', 'Joseph', 'Kamau', 'Njoki', 'Peter', 'Wambui'])
    expect(parentage(state)).toEqual([
      'Grace of Kamau, in Njoki’s house',
      'Grace of Njoki, in Njoki’s house',
      'Joseph of Kamau, in Wambui’s house',
      'Joseph of Wambui, in Wambui’s house',
      'Peter of Kamau, in Wambui’s house',
      'Peter of Wambui, in Wambui’s house',
    ])
  })
})

describe('photos in an answer', () => {
  const photo = (of: string) => ({ of, id: `photo-${of}`, hash: 'h' })
  const answer = {
    from: 'Mary',
    people: [
      { key: 'p1', name: 'Peter Kamau' },
      { key: 'p2', name: 'Grace Kamau' },
    ],
    photos: [photo('p2'), photo('anchor')],
  }

  test('are of the people the suggestion adds, and of the person asked about', () => {
    const suggestion = unwrap(collect(answer))
    const added = suggestion.changes.map((change) => change.op === 'addPerson' && change.draft.id)
    expect(photosInAnswer(answer, suggestion, joseph.id)).toEqual([
      { personId: added[1], id: 'photo-p2', hash: 'h' },
      { personId: joseph.id, id: 'photo-anchor', hash: 'h' },
    ])
  })

  test.each([
    ['someone not named', [photo('p9')]],
    ['one person twice', [photo('p1'), photo('p1')]],
    ['more than three', ['p1', 'p2', 'p3', 'anchor'].map(photo)],
  ])('of %s, make it not an answer', (_, photos) => {
    const people = [...answer.people, { key: 'p3', name: 'Ann Kamau' }]
    expect(collect({ ...answer, people, photos })).toMatchObject({
      failure: { code: 'bad-answer' },
    })
  })
})

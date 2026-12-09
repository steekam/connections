import { Result } from 'effect'
import { describe, expect, test } from 'vitest'
import {
  displayName,
  foldInbox,
  proposeSuggestion,
  reviewSuggestion,
  suggestionFromAnswer,
  type AccountId,
  type MemberRole,
  type Suggestion,
  type SuggestionId,
  type TreeState,
} from '../src/index'
import { at, by, ids, tree, unwrap } from './helpers'

const viewer = ids.next('account')
const roles = new Map<AccountId, MemberRole>([
  [by, 'owner'],
  [viewer, 'viewer'],
])
const roleAt = (account: AccountId) => roles.get(account)
const id = '07000000000000000000000007' as SuggestionId

const collect = (answer: unknown) =>
  suggestionFromAnswer(answer, { id, proposedBy: by, proposerRole: 'owner', createdAt: at })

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
        { id, proposedBy: viewer, proposerRole: 'viewer', createdAt: at },
      ),
    ).toMatchObject({ _tag: 'Failure', failure: { code: 'not-allowed' } })
    const posted = { ...unwrap(collect({ from: 'Njeri Kamau' })), proposedBy: viewer }
    expect(foldInbox(signed(posted), roleAt).size).toBe(0)
  })
})

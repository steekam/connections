import { describe, expect, test } from 'vitest'
import { foldInbox, type MemberRole, type SignedInboxItem } from '../src/index'

const owner = '01000000000000000000000001'
const viewer = '02000000000000000000000002'
const suggestionId = '03000000000000000000000003'
const roles: Record<string, MemberRole> = { [owner]: 'owner', [viewer]: 'viewer' }
const roleAt = (account: string) => roles[account]

const suggestion = {
  type: 'suggestion',
  id: suggestionId,
  source: 'relative',
  proposedBy: viewer,
  createdAt: '2026-12-10T08:00:00Z',
  changes: [{ op: 'removeRecord', kind: 'person', id: '04000000000000000000000004' }],
}
const review = {
  type: 'review',
  suggestionId,
  by: owner,
  at: '2026-12-10T09:00:00Z',
  outcome: 'rejected',
  appliedChangeIndexes: [],
}
const posted: SignedInboxItem = { item: suggestion, signer: viewer }

const statusOf = (...entries: SignedInboxItem[]) =>
  foldInbox(entries, roleAt).get(suggestionId as never)?.status

describe('who signed an inbox item', () => {
  test("a review a viewer signs in an owner's name leaves the suggestion pending", () => {
    expect(statusOf(posted, { item: review, signer: viewer })).toBe('pending')
  })

  test("the owner's own review applies, even after a forged one", () => {
    const forged = { item: { ...review, outcome: 'applied' }, signer: viewer }
    expect(statusOf(posted, forged, { item: review, signer: owner })).toBe('rejected')
  })

  test("a withdrawal signed by someone else in the proposer's name is ignored", () => {
    const withdraw = { type: 'withdraw', suggestionId, by: viewer, at: '2026-12-10T09:00:00Z' }
    expect(statusOf(posted, { item: withdraw, signer: owner })).toBe('pending')
    expect(statusOf(posted, { item: withdraw, signer: viewer })).toBe('withdrawn')
  })

  test("a suggestion signed by someone else in the proposer's name is not listed", () => {
    expect(foldInbox([{ item: suggestion, signer: owner }], roleAt).size).toBe(0)
  })
})

describe('malformed inbox items', () => {
  test('are ignored, and the items around them are still read', () => {
    const malformed = [
      null,
      'suggestion',
      { type: 'suggestion', proposedBy: viewer },
      { ...suggestion, id: '05000000000000000000000005', changes: 'all of them' },
      { ...suggestion, id: '06000000000000000000000006', changes: [{ op: 'dropEverything' }] },
      { ...review, outcome: 'whatever' },
    ].map((item) => ({ item, signer: (item as { by?: string } | null)?.by ?? viewer }))
    const views = foldInbox([...malformed, posted], roleAt)
    expect([...views.keys()]).toEqual([suggestionId])
    expect(views.get(suggestionId as never)?.status).toBe('pending')
  })
})

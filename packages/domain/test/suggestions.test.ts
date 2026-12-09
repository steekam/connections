import { Result, Schema } from 'effect'
import { describe, expect, test } from 'vitest'
import {
  addPerson,
  createUnion,
  exactDate,
  foldInbox,
  parentLink,
  proposeSuggestion,
  reviewSuggestion,
  withdrawSuggestion,
  type AccountId,
  Change,
  type InboxItem,
  type MemberRole,
  type SuggestionSource,
} from '../src/index'
import { at, by, ids, person, tree, unwrap } from './helpers'

const viewer = ids.next('account')
const editor = ids.next('account')
const roles = new Map<AccountId, MemberRole>([
  [viewer, 'viewer'],
  [editor, 'editor'],
  [by, 'owner'],
])
const roleAt = (account: AccountId) => roles.get(account)

const signed = (...items: InboxItem[]) =>
  items.map((item) => ({ item, signer: item.type === 'suggestion' ? item.proposedBy : item.by }))

const parent = person('Brian')
const base = unwrap(addPerson(tree(), parent))
const daughter = person('Imani', { birth: exactDate(2024) })
const { createdBy: _cb, createdAt: _ca, ...draft } = daughter
const addDaughter: Change[] = [
  { op: 'addPerson', draft },
  {
    op: 'addParentLink',
    draft: parentLink(daughter.id, parent.id, { id: ids.next('parentLink') }),
  },
]

const propose = (changes = addDaughter, source: SuggestionSource = 'relative') =>
  proposeSuggestion({
    id: ids.next('suggestion'),
    source,
    proposedBy: viewer,
    proposerRole: 'viewer',
    createdAt: at,
    changes,
  })

describe('Suggestion → Review → Apply', () => {
  test('a viewer proposes; an editor applies all changes as ordinary commands', () => {
    const suggestion = unwrap(propose())
    const view = foldInbox(signed(suggestion), roleAt).get(suggestion.id)
    if (!view) throw new Error('no view')
    expect(view.status).toBe('pending')
    const result = unwrap(
      reviewSuggestion(base, view, {
        reviewer: editor,
        reviewerRole: 'editor',
        at,
        accept: [0, 1],
      }),
    )
    expect(result.review.outcome).toBe('applied')
    expect(result.state.persons[daughter.id]?.createdBy).toBe(editor)
    expect(Object.keys(result.state.parentLinks)).toHaveLength(1)
    const folded = foldInbox(signed(suggestion, result.review), roleAt).get(suggestion.id)
    expect(folded?.status).toBe('applied')
  })

  test('accepting some changes is partly-applied; accepting none rejects', () => {
    const suggestion = unwrap(propose())
    const view = { suggestion, status: 'pending' as const }
    const some = unwrap(
      reviewSuggestion(base, view, { reviewer: editor, reviewerRole: 'owner', at, accept: [0] }),
    )
    expect(some.review).toMatchObject({ outcome: 'partly-applied', appliedChangeIndexes: [0] })
    const none = unwrap(
      reviewSuggestion(base, view, {
        reviewer: editor,
        reviewerRole: 'editor',
        at,
        accept: [],
        comment: 'Not ours',
      }),
    )
    expect(none.review).toMatchObject({ outcome: 'rejected', comment: 'Not ours' })
    expect(none.state).toBe(base)
  })

  test('a change that breaks a hard rule is skipped and reported', () => {
    const selfUnion: Change = {
      op: 'addUnion',
      draft: createUnion(parent.id, parent.id, { id: ids.next('union') }),
    }
    const suggestion = unwrap(propose([...addDaughter, selfUnion]))
    const result = unwrap(
      reviewSuggestion(
        base,
        { suggestion, status: 'pending' },
        { reviewer: editor, reviewerRole: 'editor', at, accept: [0, 1, 2] },
      ),
    )
    expect(result.review.outcome).toBe('partly-applied')
    expect(result.failed.map((f) => [f.index, f.violations[0]?.code])).toEqual([[2, 'self-union']])
  })

  test('only owners and editors review; viewers cannot', () => {
    const suggestion = unwrap(propose())
    const view = { suggestion, status: 'pending' as const }
    expect(
      reviewSuggestion(base, view, { reviewer: viewer, reviewerRole: 'viewer', at, accept: [0] }),
    ).toMatchObject({ _tag: 'Failure', failure: { code: 'not-allowed' } })
    // A forged review by a viewer in the stream is ignored.
    const forged: InboxItem = {
      type: 'review',
      suggestionId: suggestion.id,
      by: viewer,
      at,
      outcome: 'applied',
      appliedChangeIndexes: [0, 1],
    }
    expect(foldInbox(signed(suggestion, forged), roleAt).get(suggestion.id)?.status).toBe('pending')
  })

  test('the first answer decides', () => {
    const suggestion = unwrap(propose())
    const first: InboxItem = {
      type: 'review',
      suggestionId: suggestion.id,
      by: editor,
      at,
      outcome: 'rejected',
      appliedChangeIndexes: [],
    }
    const second: InboxItem = {
      type: 'review',
      suggestionId: suggestion.id,
      by,
      at,
      outcome: 'applied',
      appliedChangeIndexes: [0, 1],
    }
    const view = foldInbox(signed(suggestion, first, second), roleAt).get(suggestion.id)
    expect(view?.status).toBe('rejected')
    if (!view) throw new Error('no view')
    expect(
      reviewSuggestion(base, view, { reviewer: by, reviewerRole: 'owner', at, accept: [0] }),
    ).toMatchObject({ _tag: 'Failure', failure: { code: 'already-decided' } })
  })

  test('only the proposer withdraws', () => {
    const suggestion = unwrap(propose())
    const view = { suggestion, status: 'pending' as const }
    expect(withdrawSuggestion(view, editor, at)).toMatchObject({
      _tag: 'Failure',
      failure: { code: 'not-allowed' },
    })
    const withdraw = unwrap(withdrawSuggestion(view, viewer, at))
    expect(foldInbox(signed(suggestion, withdraw), roleAt).get(suggestion.id)?.status).toBe(
      'withdrawn',
    )
    const fake: InboxItem = { ...withdraw, by: editor }
    expect(foldInbox(signed(suggestion, fake), roleAt).get(suggestion.id)?.status).toBe('pending')
  })

  test('editing a suggestion means a new one that supersedes the old', () => {
    const old = unwrap(propose())
    const replacement = unwrap(
      proposeSuggestion({
        id: ids.next('suggestion'),
        source: 'relative',
        proposedBy: viewer,
        proposerRole: 'viewer',
        createdAt: at,
        changes: addDaughter.slice(0, 1),
        supersedes: old.id,
      }),
    )
    const views = foldInbox(signed(old, replacement), roleAt)
    expect(views.get(old.id)?.status).toBe('superseded')
    expect(views.get(replacement.id)?.status).toBe('pending')
  })

  test('sources: relative, match, same-as, import and form work; voice is reserved', () => {
    for (const source of ['relative', 'match', 'same-as', 'import'] as const)
      expect(Result.isSuccess(propose(addDaughter, source))).toBe(true)
    // Only owners and editors collect answers, so only they propose from a form.
    expect(
      proposeSuggestion({
        id: ids.next('suggestion'),
        source: 'form',
        proposedBy: editor,
        proposerRole: 'editor',
        createdAt: at,
        changes: addDaughter,
      }),
    ).toMatchObject({ _tag: 'Success' })
    expect(propose(addDaughter, 'voice')).toMatchObject({
      _tag: 'Failure',
      failure: { code: 'source-not-enabled' },
    })
  })

  test('non-members and empty suggestions are refused; bad indexes are refused', () => {
    expect(
      proposeSuggestion({
        id: ids.next('suggestion'),
        source: 'relative',
        proposedBy: viewer,
        proposerRole: undefined,
        createdAt: at,
        changes: addDaughter,
      }),
    ).toMatchObject({ _tag: 'Failure', failure: { code: 'not-allowed' } })
    expect(propose([])).toMatchObject({ _tag: 'Failure', failure: { code: 'no-changes' } })
    const suggestion = unwrap(propose())
    expect(
      reviewSuggestion(
        base,
        { suggestion, status: 'pending' },
        { reviewer: editor, reviewerRole: 'editor', at, accept: [5] },
      ),
    ).toMatchObject({ _tag: 'Failure', failure: { code: 'bad-change-index', index: 5 } })
  })

  test('remove and edit changes run through the same commands', () => {
    const changes: Change[] = [
      { op: 'editPerson', id: parent.id, patch: { sex: 'male' } },
      { op: 'removeRecord', kind: 'person', id: parent.id },
    ]
    const suggestion = unwrap(propose(changes))
    const result = unwrap(
      reviewSuggestion(
        base,
        { suggestion, status: 'pending' },
        { reviewer: editor, reviewerRole: 'editor', at, accept: [0, 1] },
      ),
    )
    expect(result.state.persons[parent.id]).toMatchObject({
      sex: 'male',
      removed: { by: editor, at },
    })
  })

  test('"edit then accept" applies the editor\'s version of a change', () => {
    const suggestion = unwrap(propose())
    const view = foldInbox(signed(suggestion), roleAt).get(suggestion.id)
    if (!view) throw new Error('no view')
    const result = unwrap(
      reviewSuggestion(base, view, {
        reviewer: editor,
        reviewerRole: 'editor',
        at,
        accept: [0],
        edits: { 0: { op: 'addPerson', draft: { ...draft, sex: 'female' } } },
      }),
    )
    expect(result.state.persons[daughter.id]?.sex).toBe('female')
  })

  test('a patch survives JSON, including a cleared field', () => {
    const change: Change = {
      op: 'editPerson',
      id: parent.id,
      patch: { gender: null, facts: { clan: null } },
    }
    expect(Schema.decodeUnknownSync(Change)(JSON.parse(JSON.stringify(change)))).toEqual(change)
  })
})

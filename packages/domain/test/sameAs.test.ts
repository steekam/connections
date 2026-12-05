import { describe, expect, test } from 'vitest'
import {
  answerSide,
  cancelSide,
  keepPrivately,
  markNotSame,
  putProposal,
  proposalFor,
  removeProposal,
  confirmSameAs,
  emptyVault,
  pairKey,
  personSummary,
  postSide,
  proposalStatus,
  sameAsLinkFor,
  trimSummary,
  usableForProposer,
  type PersonRef,
  type SameAsProposal,
  type TreeState,
} from '../src/index'
import { adoptionFamily, kamauGoldenFamily, unknownFatherFamily } from '../src/fixtures'
import { at, by, ids, unwrap } from './helpers'

const treeA = kamauGoldenFamily()
const treeB = unknownFatherFamily()
const treeAId = ids.next('tree')
const treeBId = ids.next('tree')
const ref = (treeId: PersonRef['treeId'], personId: string | undefined): PersonRef => {
  if (!personId) throw new Error('missing person')
  return { treeId, personId: personId as PersonRef['personId'] }
}
const refA = ref(treeAId, treeA.people['wanjiku'])
const refB = ref(treeBId, treeB.people['wangari'])

const confirm = (
  a: { ref: PersonRef; tree: TreeState } = { ref: refA, tree: treeA.state },
  b = { ref: refB, tree: treeB.state },
) =>
  confirmSameAs({
    id: ids.next('sameAsProposal'),
    a,
    b,
    proposedBy: by,
    createdAt: at,
    basis: { score: 0.82, features: [{ name: 'name', weight: 0.5 }] },
  })

describe('SameAsProposal (brief 9)', () => {
  test('starts private on both sides, with each side told about the other person', () => {
    const p = unwrap(confirm())
    expect(p.sides).toEqual({ A: { status: 'private' }, B: { status: 'private' } })
    expect(proposalStatus(p)).toBe('private')
    expect(p.disclosure.toA.name).toBe('Wangari')
    expect(p.disclosure.toB.name).toBe('Wanjiku')
  })

  test('default disclosure: name, birth year, parents; placeholder parents left out', () => {
    const summary = personSummary(treeB.state, refB.personId)
    expect(summary).toMatchObject({ name: 'Wangari', parents: ['Wambui'] })
    expect(summary?.birth).toBeDefined()
    expect(
      trimSummary(summary ?? { name: '', parents: [] }, { birth: true, parents: true }),
    ).toEqual({ name: 'Wangari', parents: [] })
  })

  test('a summary never carries the day, month, death or the family words', () => {
    const wekesa = adoptionFamily()
    const akinyi = ref(treeAId, wekesa.people['akinyi']).personId
    expect(personSummary(wekesa.state, akinyi)?.birth).toEqual({
      kind: 'exact',
      calendar: 'gregorian',
      start: { y: 1990 },
    })
    const grandma = ref(treeAId, wekesa.people['grandma']).personId
    expect(personSummary(wekesa.state, grandma)).not.toHaveProperty('death')
  })

  test('the proposer can trim each side before sending', () => {
    const p = unwrap(
      confirmSameAs({
        id: ids.next('sameAsProposal'),
        a: { ref: refA, tree: treeA.state },
        b: { ref: refB, tree: treeB.state },
        proposedBy: by,
        createdAt: at,
        basis: { score: 1, features: [] },
        trim: { toA: { parents: true, birth: true } },
      }),
    )
    expect(p.disclosure.toA).toEqual({ name: 'Wangari', parents: [] })
    expect(p.disclosure.toB).toEqual(personSummary(treeA.state, refA.personId))
  })

  test('placeholders and same-tree pairs cannot be proposed', () => {
    const placeholderRef = ref(treeBId, treeB.people['unknownFather'])
    expect(confirm(undefined, { ref: placeholderRef, tree: treeB.state })).toMatchObject({
      _tag: 'Failure',
      failure: { code: 'placeholder' },
    })
    expect(confirm(undefined, { ref: { ...refA }, tree: treeA.state })).toMatchObject({
      _tag: 'Failure',
      failure: { code: 'same-tree' },
    })
  })

  test('sides move independently: private → pending → approved / rejected', () => {
    let p: SameAsProposal = unwrap(confirm())
    p = unwrap(postSide(p, 'A', ids.next('suggestion'), at))
    expect(proposalStatus(p)).toBe('pending')
    p = unwrap(answerSide(p, 'A', 'approved', by, at))
    expect(proposalStatus(p)).toBe('approved-in-one')
    p = unwrap(postSide(p, 'B', ids.next('suggestion')))
    p = unwrap(answerSide(p, 'B', 'approved', by, at))
    expect(proposalStatus(p)).toBe('approved')
    expect(p.sides.A).toMatchObject({ status: 'approved', reviewedBy: by })
  })

  test('the first answer decides; later answers and re-posts are refused', () => {
    let p = unwrap(postSide(unwrap(confirm()), 'B', ids.next('suggestion')))
    p = unwrap(answerSide(p, 'B', 'rejected', by, at))
    expect(proposalStatus(p)).toBe('rejected')
    expect(answerSide(p, 'B', 'approved', by, at)).toMatchObject({
      _tag: 'Failure',
      failure: { code: 'wrong-state', status: 'rejected' },
    })
    expect(postSide(p, 'B', ids.next('suggestion'))).toMatchObject({ _tag: 'Failure' })
    expect(answerSide(unwrap(confirm()), 'A', 'approved', by, at)).toMatchObject({
      _tag: 'Failure',
      failure: { status: 'private' },
    })
  })

  test('a side is cancelled when the proposer loses access before posting', () => {
    const p = unwrap(cancelSide(unwrap(confirm()), 'B'))
    expect(proposalStatus(p)).toBe('cancelled')
    expect(usableForProposer(p, emptyVault())).toBe(false)
  })

  test('the proposer uses a private link unless marked "not the same"', () => {
    const p = unwrap(confirm())
    expect(usableForProposer(p, emptyVault())).toBe(true)
    const vault = { ...emptyVault(), notSame: { [pairKey(refB, refA)]: { a: refA, b: refB, at } } }
    expect(usableForProposer(p, vault)).toBe(false)
    expect(pairKey(refA, refB)).toBe(pairKey(refB, refA))
  })

  test('approval writes a SameAsLink with the sealed remote ref and the disclosure', () => {
    const p = unwrap(confirm())
    const sealed = new Uint8Array([1, 2, 3])
    const link = sameAsLinkFor(p, 'A', {
      id: ids.next('sameAs'),
      sealedRemote: sealed,
      approvedBy: by,
      approvedAt: at,
    })
    expect(link).toMatchObject({
      localPersonId: refA.personId,
      remote: sealed,
      remoteSummary: p.disclosure.toA,
    })
  })
})

describe('vault records', () => {
  test('a declined link is used only when the proposer keeps it', () => {
    const p = unwrap(confirm())
    const posted = unwrap(postSide(p, 'A', ids.next('suggestion')))
    const declined = unwrap(answerSide(posted, 'A', 'rejected', by, at))
    expect(usableForProposer(declined, emptyVault())).toBe(false)
    expect(usableForProposer(keepPrivately(declined), emptyVault())).toBe(true)
  })

  test('not the same removes the proposal and a new proposal clears it', () => {
    const p = unwrap(confirm())
    const vault = putProposal(emptyVault(), p)
    expect(proposalFor(vault, refB, refA)?.id).toBe(p.id)
    const no = markNotSame(vault, refA, refB, at)
    expect(Object.keys(no.proposals)).toHaveLength(0)
    expect(pairKey(refA, refB) in no.notSame).toBe(true)
    expect(Object.keys(putProposal(no, p).notSame)).toHaveLength(0)
    expect(Object.keys(removeProposal(vault, p.id).proposals)).toHaveLength(0)
  })
})

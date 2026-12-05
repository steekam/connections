import { Result, Schema } from 'effect'
import type { FuzzyDate } from './dates'
import { DESCENT_TYPES, indexTree } from './tree'
import {
  AccountId,
  IsoInstant,
  PersonId,
  SameAsProposalId,
  SuggestionId,
  TreeId,
  type SameAsLinkId,
} from './ids'
import { birthDate, displayName, isMatchCandidate } from './person'
import { PersonSummary, type SameAsLink, type TreeState } from './records'
import { parentsOf } from './graph'

/** A person in a specific tree: the global key for cross-tree discovery. */
export const PersonRef = Schema.Struct({ treeId: TreeId, personId: PersonId })
export type PersonRef = typeof PersonRef.Type

export const Side = Schema.Literals(['A', 'B'])
export type Side = typeof Side.Type

/**
 * One tree's view of a proposal. private: only the proposer knows. pending: posted to the tree's
 * inbox as a 'same-as' suggestion. approved / rejected: an editor of that tree answered (the
 * first answer decides). cancelled: the proposer lost access before posting.
 */
export const SideStatus = Schema.Literals([
  'private',
  'pending',
  'approved',
  'rejected',
  'cancelled',
])
export type SideStatus = typeof SideStatus.Type

export const SideState = Schema.Struct({
  status: SideStatus,
  suggestionId: Schema.optionalKey(SuggestionId),
  /** Posting is delayed to blur timing (crypto-design §8). */
  postAfter: Schema.optionalKey(IsoInstant),
  reviewedBy: Schema.optionalKey(AccountId),
  at: Schema.optionalKey(IsoInstant),
})
export type SideState = typeof SideState.Type

export const MatchFeature = Schema.Struct({ name: Schema.String, weight: Schema.Finite })
export type MatchFeature = typeof MatchFeature.Type

/**
 * "Person P in tree A is the same human as person Q in tree B" (brief 9). Lives in the
 * proposer's private vault; each side is approved or rejected independently.
 */
export const SameAsProposal = Schema.Struct({
  id: SameAsProposalId,
  refA: PersonRef,
  refB: PersonRef,
  proposedBy: AccountId,
  createdAt: IsoInstant,
  basis: Schema.Struct({
    score: Schema.Finite,
    features: Schema.Array(MatchFeature),
    note: Schema.optionalKey(Schema.String),
  }),
  /** What each side's reviewer sees about the other person; the proposer may trim it. */
  disclosure: Schema.Struct({ toA: PersonSummary, toB: PersonSummary }),
  sides: Schema.Struct({ A: SideState, B: SideState }),
  /** The proposer kept the link for themselves after a family declined it. */
  keepPrivately: Schema.optionalKey(Schema.Boolean),
})
export type SameAsProposal = typeof SameAsProposal.Type

/** The user's private, encrypted vault document. */
export const PersonalVault = Schema.Struct({
  proposals: Schema.Record(SameAsProposalId, SameAsProposal),
  /** "Not the same person, don't ask again". Key = pairKey(a, b). */
  notSame: Schema.Record(
    Schema.String,
    Schema.Struct({ a: PersonRef, b: PersonRef, at: IsoInstant }),
  ),
  savedQueries: Schema.Array(
    Schema.Struct({ a: PersonRef, b: PersonRef, label: Schema.optionalKey(Schema.String) }),
  ),
})
export type PersonalVault = typeof PersonalVault.Type

export type SameAsError =
  | { code: 'same-tree' }
  | { code: 'placeholder' }
  | { code: 'missing-person' }
  | { code: 'wrong-state'; side: Side; status: SideStatus }
  | { code: 'not-allowed' }

export const refKey = (ref: PersonRef): string => `${ref.treeId}/${ref.personId}`

/** Order-independent key for a pair of people. */
export const pairKey = (a: PersonRef, b: PersonRef): string => {
  const [x, y] = [refKey(a), refKey(b)].sort()
  return `${x}|${y}`
}

const yearOnly = (date: FuzzyDate): FuzzyDate | undefined => {
  const { kind, calendar, start, end } = date
  if (kind === 'unknown' || !start) return undefined
  // Widen "before March 1960" and "after March 1960" so the year alone still covers them.
  const shift = start.m === undefined ? 0 : kind === 'before' ? 1 : kind === 'after' ? -1 : 0
  return { kind, calendar, start: { y: start.y + shift }, ...(end ? { end: { y: end.y } } : {}) }
}

/**
 * Default disclosure (brief 21): primary name, birth year or year range, and the names of the
 * person's descent parents. No exact dates, no death, no words the family used for the date.
 * Placeholder parents are left out.
 */
export const personSummary = (state: TreeState, personId: PersonId): PersonSummary | undefined => {
  const index = indexTree(state)
  const person = index.person(personId)
  if (!person) return undefined
  const order = state.meta.settings.nameOrder
  const date = birthDate(person)
  const birth = date ? yearOnly(date) : undefined
  return {
    name: displayName(person, order),
    ...(birth ? { birth } : {}),
    parents: parentsOf(index, personId)
      .filter((p) => DESCENT_TYPES.has(p.link.type) && !p.parent.isPlaceholder)
      .map((p) => displayName(p.parent, order)),
  }
}

/** Fields the proposer may drop from a summary before sending it. The name always stays. */
export interface Trim {
  birth?: boolean
  parents?: boolean
}

export const trimSummary = (summary: PersonSummary, trim: Trim): PersonSummary => ({
  name: summary.name,
  ...(summary.birth && !trim.birth ? { birth: summary.birth } : {}),
  parents: trim.parents ? [] : summary.parents,
})

export interface ConfirmInput {
  id: SameAsProposalId
  a: { ref: PersonRef; tree: TreeState }
  b: { ref: PersonRef; tree: TreeState }
  proposedBy: AccountId
  createdAt: IsoInstant
  basis: SameAsProposal['basis']
  trim?: { toA?: Trim; toB?: Trim }
}

/**
 * The user confirms that two people are the same. Both sides start private. Placeholders cannot
 * be linked: an "Unknown father" in two trees says nothing about who he was (brief 13).
 */
export const confirmSameAs = (input: ConfirmInput): Result.Result<SameAsProposal, SameAsError> => {
  const { a, b } = input
  if (a.ref.treeId === b.ref.treeId) return Result.fail({ code: 'same-tree' })
  const personA = a.tree.persons[a.ref.personId]
  const personB = b.tree.persons[b.ref.personId]
  if (!personA || !personB) return Result.fail({ code: 'missing-person' })
  if (personA.isPlaceholder || personB.isPlaceholder) return Result.fail({ code: 'placeholder' })
  if (!isMatchCandidate(personA) || !isMatchCandidate(personB)) {
    return Result.fail({ code: 'missing-person' })
  }
  const aboutA = personSummary(a.tree, a.ref.personId)
  const aboutB = personSummary(b.tree, b.ref.personId)
  if (!aboutA || !aboutB) return Result.fail({ code: 'missing-person' })
  return Result.succeed({
    id: input.id,
    refA: a.ref,
    refB: b.ref,
    proposedBy: input.proposedBy,
    createdAt: input.createdAt,
    basis: input.basis,
    // Tree A's reviewer learns about B's person, and the other way round.
    disclosure: {
      toA: trimSummary(aboutB, input.trim?.toA ?? {}),
      toB: trimSummary(aboutA, input.trim?.toB ?? {}),
    },
    sides: { A: { status: 'private' }, B: { status: 'private' } },
  })
}

const moveSide = (
  proposal: SameAsProposal,
  side: Side,
  from: readonly SideStatus[],
  next: SideState,
): Result.Result<SameAsProposal, SameAsError> => {
  const current = proposal.sides[side]
  if (!from.includes(current.status))
    return Result.fail({ code: 'wrong-state', side, status: current.status })
  return Result.succeed({ ...proposal, sides: { ...proposal.sides, [side]: next } })
}

/** private → pending: the side's 'same-as' suggestion was posted to that tree's inbox. */
export const postSide = (
  proposal: SameAsProposal,
  side: Side,
  suggestionId: SuggestionId,
  postAfter?: IsoInstant,
) =>
  moveSide(proposal, side, ['private'], {
    status: 'pending',
    suggestionId,
    ...(postAfter === undefined ? {} : { postAfter }),
  })

/** pending → approved or rejected. The first answer decides; later answers are refused. */
export const answerSide = (
  proposal: SameAsProposal,
  side: Side,
  answer: 'approved' | 'rejected',
  by: AccountId,
  at: IsoInstant,
) => {
  const current = proposal.sides[side]
  return moveSide(proposal, side, ['pending'], {
    ...current,
    status: answer,
    reviewedBy: by,
    at,
  })
}

/** private → cancelled, when the proposer can no longer read that tree. */
export const cancelSide = (proposal: SameAsProposal, side: Side) =>
  moveSide(proposal, side, ['private'], { status: 'cancelled' })

export type ProposalStatus =
  | 'private'
  | 'pending'
  | 'approved-in-one'
  | 'approved'
  | 'rejected'
  | 'cancelled'

/** One word for the whole proposal, for lists. */
export const proposalStatus = (proposal: SameAsProposal): ProposalStatus => {
  const states = [proposal.sides.A.status, proposal.sides.B.status]
  if (states.every((s) => s === 'approved')) return 'approved'
  if (states.includes('rejected')) return 'rejected'
  if (states.includes('cancelled')) return 'cancelled'
  if (states.includes('approved')) return 'approved-in-one'
  if (states.includes('pending')) return 'pending'
  return 'private'
}

/**
 * Whether the link may be used by discovery for a given account. The proposer always uses
 * their own links, unless they marked the pair "not the same" (brief 9 and 13). Other members
 * see a link only in a tree where it was approved, as a SameAsLink in that document.
 */
export const usableForProposer = (proposal: SameAsProposal, vault: PersonalVault): boolean =>
  !(pairKey(proposal.refA, proposal.refB) in vault.notSame) &&
  proposalStatus(proposal) !== 'cancelled' &&
  (proposalStatus(proposal) !== 'rejected' || proposal.keepPrivately === true)

/**
 * The record written into the tree on approval. `sealedRemote` is the other side's PersonRef
 * sealed by @tawi/crypto so members who cannot read that tree learn only that a link exists.
 */
export const sameAsLinkFor = (
  proposal: SameAsProposal,
  side: Side,
  input: {
    id: SameAsLinkId
    sealedRemote: Uint8Array
    approvedBy: AccountId
    approvedAt: IsoInstant
  },
): SameAsLink => ({
  id: input.id,
  localPersonId: side === 'A' ? proposal.refA.personId : proposal.refB.personId,
  remote: input.sealedRemote,
  remoteSummary: side === 'A' ? proposal.disclosure.toA : proposal.disclosure.toB,
  proposedBy: proposal.proposedBy,
  approvedBy: input.approvedBy,
  approvedAt: input.approvedAt,
})

export const emptyVault = (): PersonalVault => ({ proposals: {}, notSame: {}, savedQueries: [] })

/** After a family declined: the proposer keeps the link for themselves anyway. */
export const keepPrivately = (proposal: SameAsProposal): SameAsProposal => ({
  ...proposal,
  keepPrivately: true,
})

/** Stores or replaces a proposal in the vault. A new proposal for a pair also clears "not the same". */
export const putProposal = (vault: PersonalVault, proposal: SameAsProposal): PersonalVault => {
  const { [pairKey(proposal.refA, proposal.refB)]: _cleared, ...notSame } = vault.notSame
  return { ...vault, proposals: { ...vault.proposals, [proposal.id]: proposal }, notSame }
}

export const removeProposal = (vault: PersonalVault, id: SameAsProposalId): PersonalVault => {
  const { [id]: _gone, ...proposals } = vault.proposals
  return { ...vault, proposals }
}

/** "Not the same person": remembered in the vault so the pair is not suggested again. */
export const markNotSame = (
  vault: PersonalVault,
  a: PersonRef,
  b: PersonRef,
  at: IsoInstant,
): PersonalVault => {
  const proposals = Object.fromEntries(
    Object.entries(vault.proposals).filter(([, p]) => pairKey(p.refA, p.refB) !== pairKey(a, b)),
  )
  return { ...vault, proposals, notSame: { ...vault.notSame, [pairKey(a, b)]: { a, b, at } } }
}

/** The proposal for a pair, if the vault holds one. */
export const proposalFor = (
  vault: PersonalVault,
  a: PersonRef,
  b: PersonRef,
): SameAsProposal | undefined =>
  Object.values(vault.proposals).find((p) => pairKey(p.refA, p.refB) === pairKey(a, b))

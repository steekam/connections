import type { TreeId } from './ids'
import type { SameAsLink, TreeState } from './records'
import {
  pairKey,
  refKey,
  type PersonalVault,
  type PersonRef,
  type SameAsProposal,
  type Side,
  type SideStatus,
} from './sameAs'

/**
 * Where a same-person link stands, in the words the app shows:
 * confirmed (both families approved), one-family (approved by one, the other has not answered),
 * disputed (approved by one family, declined by the other), waiting (nobody approved yet),
 * declined (a family said no), cancelled.
 */
export type LinkStanding =
  | 'confirmed'
  | 'one-family'
  | 'disputed'
  | 'waiting'
  | 'declined'
  | 'cancelled'

export interface LinkRecord {
  a: PersonRef
  b: PersonRef
  sides: { A: SideStatus; B: SideStatus }
  /** The link is in this account's own vault. */
  mine: boolean
  /** The proposer kept a declined link for themselves. */
  keepPrivately?: boolean
}

const RANK: Record<SideStatus, number> = {
  approved: 5,
  rejected: 4,
  pending: 3,
  private: 2,
  cancelled: 1,
}

export const standingOf = (sides: LinkRecord['sides']): LinkStanding => {
  const states = [sides.A, sides.B]
  if (states.every((s) => s === 'approved')) return 'confirmed'
  const approved = states.includes('approved')
  if (approved && states.includes('rejected')) return 'disputed'
  if (approved) return 'one-family'
  if (states.includes('rejected')) return 'declined'
  if (states.includes('cancelled')) return 'cancelled'
  return 'waiting'
}

/** Puts the two people in a fixed order, so the same pair always looks the same. */
export const orient = (record: LinkRecord): LinkRecord =>
  refKey(record.a) <= refKey(record.b)
    ? record
    : { ...record, a: record.b, b: record.a, sides: { A: record.sides.B, B: record.sides.A } }

const merge = (x: LinkRecord, y: LinkRecord): LinkRecord => {
  const side = (s: Side): SideStatus =>
    RANK[x.sides[s]] >= RANK[y.sides[s]] ? x.sides[s] : y.sides[s]
  return {
    a: x.a,
    b: x.b,
    sides: { A: side('A'), B: side('B') },
    mine: x.mine || y.mine,
    ...(x.keepPrivately || y.keepPrivately ? { keepPrivately: true } : {}),
  }
}

export const fromProposal = (proposal: SameAsProposal): LinkRecord => ({
  a: proposal.refA,
  b: proposal.refB,
  sides: { A: proposal.sides.A.status, B: proposal.sides.B.status },
  mine: true,
  ...(proposal.keepPrivately ? { keepPrivately: true } : {}),
})

/** An approved link read from a tree document: that tree's side is approved. */
export const fromTreeLink = (treeId: TreeId, link: SameAsLink, remote: PersonRef): LinkRecord => ({
  a: { treeId, personId: link.localPersonId },
  b: remote,
  sides: { A: 'approved', B: 'pending' },
  mine: false,
})

export interface CollectInput {
  vault: PersonalVault
  trees: readonly { treeId: TreeId; state: TreeState }[]
  /** Opens the sealed remote person of a link, when this account can read that tree. */
  unseal: (link: SameAsLink, treeId: TreeId) => PersonRef | undefined
  /** Other knowledge, such as another family's decline read from its inbox. */
  extra?: readonly LinkRecord[]
}

/** Every link this account knows of, one record per pair, merged from all sources. */
export const collectLinks = (input: CollectInput): LinkRecord[] => {
  const byPair = new Map<string, LinkRecord>()
  const add = (record: LinkRecord): void => {
    const oriented = orient(record)
    const key = pairKey(oriented.a, oriented.b)
    const known = byPair.get(key)
    byPair.set(key, known ? merge(known, oriented) : oriented)
  }
  for (const proposal of Object.values(input.vault.proposals)) add(fromProposal(proposal))
  for (const { treeId, state } of input.trees) {
    for (const link of Object.values(state.sameAsLinks)) {
      if (link.removed) continue
      const remote = input.unseal(link, treeId)
      if (remote) add(fromTreeLink(treeId, link, remote))
    }
  }
  for (const record of input.extra ?? []) add(record)
  return [...byPair.values()].filter((r) => !(pairKey(r.a, r.b) in input.vault.notSame))
}

/**
 * Whether discovery uses the link. Approved links count for everyone who can read the tree;
 * a link nobody approved yet, or one a family declined, only for the person who proposed it
 * (a declined one only if they chose to keep it).
 */
export const isUsed = (record: LinkRecord): boolean => {
  switch (standingOf(record.sides)) {
    case 'confirmed':
    case 'one-family':
    case 'disputed':
      return true
    case 'waiting':
      return record.mine
    case 'declined':
      return record.mine && record.keepPrivately === true
    case 'cancelled':
      return false
  }
}

const STRENGTH: Record<LinkStanding, number> = {
  confirmed: 0,
  'one-family': 1,
  disputed: 2,
  waiting: 3,
  declined: 4,
  cancelled: 5,
}

/** Strongest first, so when links clash the better supported one wins. */
export const byStrength = (x: LinkRecord, y: LinkRecord): number =>
  STRENGTH[standingOf(x.sides)] - STRENGTH[standingOf(y.sides)] ||
  pairKey(x.a, x.b).localeCompare(pairKey(y.a, y.b))

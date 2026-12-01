/** "Add a wife, a child, a parent, a brother": the compound changes the editor makes. */
import { Result } from 'effect'
import {
  addParentLink,
  addPerson,
  addUnion,
  chain,
  createUnion,
  editParentLink,
  editUnion,
  parentLink,
  type CommandResult,
  type Step,
  type UnionDraft,
} from './commands'
import { toInterval } from './dates'
import type { IdSource, PersonId, UnionId } from './ids'
import { createPlaceholder, type PlaceholderInput } from './person'
import type { ParentLink, ParentLinkType, Person, TreeState, Union } from './records'
import { isActivePerson, valuesOf } from './tree'

/** A new person to add, or the id of someone already in the tree. */
export type Relative = Person | PersonId

const idOf = (relative: Relative): PersonId =>
  typeof relative === 'string' ? relative : relative.id

const addIfNew = (relative: Relative): Step[] =>
  typeof relative === 'string' ? [] : [(s) => addPerson(s, relative)]

const rankKey = (union: Union, id: PersonId) =>
  union.partnerA === id ? ('rankForA' as const) : ('rankForB' as const)

/**
 * A person's current partnerships in order: by recorded rank, then by when they started.
 * "Second wife" means second in this list.
 */
export const activeUnions = (state: TreeState, id: PersonId): Union[] => {
  const started = (union: Union): number =>
    (union.start ? toInterval(union.start, state.meta.settings)?.earliest : undefined) ?? Infinity
  return valuesOf(state.unions)
    .filter(
      (u) =>
        !u.removed &&
        (u.partnerA === id || u.partnerB === id) &&
        isActivePerson(state, u.partnerA) &&
        isActivePerson(state, u.partnerB),
    )
    .sort(
      (a, b) =>
        (a[rankKey(a, id)] ?? Infinity) - (b[rankKey(b, id)] ?? Infinity) ||
        started(a) - started(b) ||
        0,
    )
}

export const unionBetween = (state: TreeState, a: PersonId, b: PersonId): Union | undefined =>
  activeUnions(state, a).find((u) => u.partnerA === b || u.partnerB === b)

const numberAs = (id: PersonId, unions: Union[], rankAt: (index: number) => number): Step[] =>
  unions.flatMap((union, index): Step[] => {
    const key = rankKey(union, id)
    const rank = rankAt(index)
    return union[key] === rank ? [] : [(s) => editUnion(s, union.id, { [key]: rank })]
  })

const clampRank = (rank: number, count: number): number => Math.min(Math.max(1, rank), count)

/**
 * Adds a partnership and numbers both people's partnerships 1, 2, 3. `rank` is where the new one
 * comes among `personId`'s partnerships; by default it comes last.
 */
export const addPartnership = (
  state: TreeState,
  personId: PersonId,
  partner: Relative,
  draft: Omit<UnionDraft, 'rankForA' | 'rankForB'>,
  rank?: number,
): CommandResult => {
  const partnerId = idOf(partner)
  const mine = activeUnions(state, personId)
  const theirs = typeof partner === 'string' ? activeUnions(state, partner) : []
  const place = clampRank(rank ?? mine.length + 1, mine.length + 1)
  const union = createUnion(personId, partnerId, {
    ...draft,
    rankForA: place,
    rankForB: theirs.length + 1,
  })
  return chain(state, [
    ...addIfNew(partner),
    ...numberAs(personId, mine, (i) => (i + 1 < place ? i + 1 : i + 2)),
    ...numberAs(partnerId, theirs, (i) => i + 1),
    (s) => addUnion(s, union),
  ])
}

/** Moves one partnership to another place in `personId`'s order. */
export const moveUnion = (
  state: TreeState,
  unionId: UnionId,
  personId: PersonId,
  rank: number,
): CommandResult => {
  const unions = activeUnions(state, personId)
  const moved = unions.find((u) => u.id === unionId)
  if (!moved) return Result.fail([{ code: 'unknown-record', recordId: unionId }])
  const order = unions.filter((u) => u !== moved)
  order.splice(clampRank(rank, unions.length) - 1, 0, moved)
  return chain(
    state,
    numberAs(personId, order, (i) => i + 1),
  )
}

const linked = (state: TreeState, childId: PersonId, parentId: PersonId): ParentLink | undefined =>
  valuesOf(state.parentLinks).find(
    (l) => !l.removed && l.childId === childId && l.parentId === parentId,
  )

export interface ChildDraft {
  child: Relative
  /** The other parent, when known. */
  otherParentId?: PersonId
  /** How the child is `parentId`'s child. */
  type: ParentLinkType
}

/**
 * Adds a child of `parentId`, and of the other parent when given. The links name the couple's
 * partnership, so children group under their mother. A step-child is the other parent's own.
 */
export const addChildOf = (
  state: TreeState,
  parentId: PersonId,
  draft: ChildDraft,
  ids: IdSource,
): CommandResult => {
  const childId = idOf(draft.child)
  const { otherParentId, type } = draft
  const unionId = otherParentId ? unionBetween(state, parentId, otherParentId)?.id : undefined
  const link = (parent: PersonId, linkType: ParentLinkType) =>
    parentLink(childId, parent, {
      id: ids.next('parentLink'),
      type: linkType,
      ...(unionId ? { unionId } : {}),
    })
  const links = [link(parentId, type)]
  if (otherParentId && !linked(state, childId, otherParentId)) {
    links.push(link(otherParentId, type === 'step' ? 'biological' : type))
  }
  return chain(state, [
    ...addIfNew(draft.child),
    ...links.map(
      (l): Step =>
        (s) =>
          addParentLink(s, l),
    ),
  ])
}

export interface ParentDraft {
  parent: Relative
  type: ParentLinkType
  /** Another parent of this child who is, or was, the new parent's partner. */
  coupleWith?: PersonId
}

export const addParentOf = (
  state: TreeState,
  childId: PersonId,
  draft: ParentDraft,
  ids: IdSource,
): CommandResult => {
  const parentId = idOf(draft.parent)
  const { coupleWith, type } = draft
  const existing = coupleWith ? unionBetween(state, coupleWith, parentId) : undefined
  const unionId = coupleWith ? (existing?.id ?? ids.next('union')) : undefined
  const other = coupleWith ? linked(state, childId, coupleWith) : undefined
  return chain(state, [
    ...addIfNew(draft.parent),
    ...(coupleWith && !existing && unionId
      ? [(s: TreeState) => addPartnership(s, coupleWith, parentId, { id: unionId })]
      : []),
    (s) =>
      addParentLink(
        s,
        parentLink(childId, parentId, {
          id: ids.next('parentLink'),
          type,
          ...(unionId ? { unionId } : {}),
        }),
      ),
    ...(other && unionId && !other.unionId
      ? [(s: TreeState) => editParentLink(s, other.id, { unionId })]
      : []),
  ])
}

/**
 * Adds a brother or sister who shares `parentIds` with `personId`. With no known parent, both
 * are linked to one unnamed parent (brief 13).
 */
export const addSiblingOf = (
  state: TreeState,
  personId: PersonId,
  sibling: Relative,
  parentIds: readonly PersonId[],
  stamp: PlaceholderInput,
  ids: IdSource,
): CommandResult => {
  const siblingId = idOf(sibling)
  const link = (
    child: PersonId,
    parent: PersonId,
    like?: Pick<ParentLink, 'type' | 'unionId'>,
  ): Step => {
    const record = parentLink(child, parent, {
      id: ids.next('parentLink'),
      type: like?.type ?? 'biological',
      ...(like?.unionId ? { unionId: like.unionId } : {}),
    })
    return (s) => addParentLink(s, record)
  }
  if (parentIds.length === 0) {
    const unknownParent = createPlaceholder(stamp, ids)
    return chain(state, [
      ...addIfNew(sibling),
      (s) => addPerson(s, unknownParent),
      link(personId, unknownParent.id),
      link(siblingId, unknownParent.id),
    ])
  }
  return chain(state, [
    ...addIfNew(sibling),
    ...parentIds.map((parentId) => link(siblingId, parentId, linked(state, personId, parentId))),
  ])
}

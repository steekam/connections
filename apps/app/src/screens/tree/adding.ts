/** The relative being added from the tree, and the family as it will be once they are saved. */
import {
  activeUnions,
  addChildOf,
  addParentOf,
  addPartnership,
  addSiblingOf,
  createPerson,
  newId,
  otherPartner,
  parentsOf,
  randomIds,
  type PersonId,
  type Sex,
  type TreeState,
} from '@tawi/domain'
import { Result } from 'effect'
import { newParentType } from '../../data/relatives'
import { stamp, type Family } from '../../state/family'
import type { Relative } from '../add-relative'

export type Adding = {
  relative: Relative
  /** Whose relative. */
  id: PersonId
  /** Set when the tap already said whose child: a marriage, or "Child with Akoth". */
  otherParent?: PersonId
  /** The other parent of the last child saved, offered again in the next form. */
  chosen?: PersonId
}

const NEW: Record<Relative, string> = {
  child: 'New child',
  partner: 'New partner',
  parent: 'New parent',
  sibling: 'New brother or sister',
}

export const partnersOf = (family: Family, id: PersonId): PersonId[] => [
  ...new Set(
    activeUnions(family.state, id)
      .map((union) => otherPartner(union, id))
      .filter((other) => family.index.person(other)),
  ),
]

export type Draft = {
  state: TreeState
  /** The stand-in drawn where the new person will be. */
  id: PersonId
  /** Whose relatives must be opened when the new person would fall outside the chart. */
  open: PersonId[]
}

/** Runs the add on a copy with a stand-in, so that the chart can show where they will land. */
export const draft = (family: Family, adding: Adding): Draft | undefined => {
  const { state, index } = family
  const { relative, id } = adding
  const parents = parentsOf(index, id).map((entry) => entry.parent)
  const partners = partnersOf(family, id)
  const mine = state.persons[id]!.sex
  const sex: Sex =
    relative === 'partner'
      ? mine === 'male'
        ? 'female'
        : mine === 'female'
          ? 'male'
          : 'unknown'
      : relative === 'parent'
        ? parents.some((p) => p.sex === 'female')
          ? 'male'
          : 'female'
        : 'unknown'
  const person = createPerson({
    names: [{ parts: [{ type: 'given', value: NEW[relative] }], kind: 'birth' }],
    sex,
    ...stamp(),
  })
  const other =
    adding.otherParent ?? adding.chosen ?? (partners.length === 1 ? partners[0] : undefined)
  // With several partners the form asks; until then there is no one place to show.
  if (relative === 'child' && !other && partners.length > 1) return undefined
  const tried =
    relative === 'child'
      ? addChildOf(
          state,
          id,
          { child: person, type: 'biological', ...(other ? { otherParentId: other } : {}) },
          randomIds,
        )
      : relative === 'partner'
        ? addPartnership(
            state,
            id,
            person,
            { id: newId('union'), kind: 'marriage-customary', status: 'unknown' },
            partners.length + 1,
          )
        : relative === 'parent'
          ? addParentOf(state, id, { parent: person, type: newParentType(family, id) }, randomIds)
          : addSiblingOf(
              state,
              id,
              person,
              parents.map((p) => p.id),
              stamp(),
              randomIds,
            )
  if (Result.isFailure(tried)) return undefined
  return {
    state: tried.success,
    id: person.id,
    open: relative === 'sibling' ? parents.map((p) => p.id) : [id],
  }
}

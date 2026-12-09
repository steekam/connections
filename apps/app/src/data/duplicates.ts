/** "Is this the same person?": a new person who looks like someone already in the family. */
import {
  applyChange,
  birthDate,
  certainlyBefore,
  indexTree,
  isMatchCandidate,
  primaryName,
  toInterval,
  type Person,
  type PersonId,
  type Suggestion,
  type TreeState,
} from '@tawi/domain'
import type { SearchHit } from '@tawi/search'
import { Result } from 'effect'

export type Twin = { newId: PersonId; existingId: PersonId }

/** What asks the family's name index; the finder worker answers in the app. */
export type NameSearch = (query: string) => Promise<readonly SearchHit[]> | readonly SearchHit[]

const wordsOf = (person: Person, type: 'given' | 'family'): string =>
  (primaryName(person)?.parts ?? [])
    .filter((part) => part.type === type)
    .map((part) => part.value)
    .join(' ')
    .trim()

const fold = (text: string): string =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase().replace(/\s+/g, ' ').trim()

/** People that `after` has and `before` did not, each with the parents they were just given. */
export const addedPeople = (
  before: TreeState,
  after: TreeState,
): { person: Person; parents: PersonId[] }[] => {
  const index = indexTree(after)
  return Object.values(after.persons)
    .filter((person) => !before.persons[person.id] && !person.removed && isMatchCandidate(person))
    .map((person) => ({
      person,
      parents: index.linksOfChild(person.id).map((link) => link.parentId),
    }))
}

const yearsOverlap = (state: TreeState, a: Person, b: Person): boolean => {
  const first = birthDate(a)
  const second = birthDate(b)
  if (!first || !second) return false
  const x = toInterval(first, state.meta.settings)
  const y = toInterval(second, state.meta.settings)
  return x !== undefined && y !== undefined && !certainlyBefore(x, y) && !certainlyBefore(y, x)
}

/**
 * The people in `before` that a person added by the change may be. A similar name is not enough:
 * their years of birth must overlap, or they must share a parent. Nobody is offered when the
 * years are unknown on either side and no parent is shared.
 */
export const findTwins = async (
  before: TreeState,
  after: TreeState,
  search: NameSearch,
): Promise<Twin[]> => {
  const known = indexTree(before)
  const twins: Twin[] = []
  for (const { person, parents } of addedPeople(before, after)) {
    const given = wordsOf(person, 'given')
    if (!given) continue
    const family = fold(wordsOf(person, 'family'))
    for (const hit of await search(given)) {
      const other = known.person(hit.personId)
      if (!other || !isMatchCandidate(other) || hit.partial) continue
      if (hit.matched.some((word) => word.field !== 'name' || word.match === 'prefix')) continue
      const otherFamily = fold(wordsOf(other, 'family'))
      if (family && otherFamily && family !== otherFamily) continue
      if (person.sex !== 'unknown' && other.sex !== 'unknown' && person.sex !== other.sex) continue
      if (parents.includes(other.id)) continue
      const shared = known.linksOfChild(other.id).some((link) => parents.includes(link.parentId))
      if (shared || yearsOverlap(after, person, other)) {
        twins.push({ newId: person.id, existingId: other.id })
        break
      }
    }
  }
  return twins
}

/** The people already in the family that someone in a suggestion may be, to ask at review. */
export const findSuggestedTwins = (
  state: TreeState,
  { changes, proposedBy, createdAt }: Suggestion,
  search: NameSearch,
): Promise<Twin[]> => {
  const after = changes.reduce((tried, change) => {
    const result = applyChange(tried, change, { by: proposedBy, at: createdAt })
    return Result.isSuccess(result) ? result.success : tried
  }, state)
  return findTwins(state, after, search)
}

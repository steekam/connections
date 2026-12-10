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
  type TreeIndex,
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

/** The people in `before` with a similar name, who could be `person` as far as the name goes. */
const namesakes = async (known: TreeIndex, person: Person, search: NameSearch) => {
  const given = wordsOf(person, 'given')
  if (!given) return []
  const family = fold(wordsOf(person, 'family'))
  return (await search(given)).flatMap((hit) => {
    const other = known.person(hit.personId)
    if (!other || !isMatchCandidate(other) || hit.partial) return []
    if (hit.matched.some((word) => word.field !== 'name' || word.match === 'prefix')) return []
    const otherFamily = fold(wordsOf(other, 'family'))
    if (family && otherFamily && family !== otherFamily) return []
    if (person.sex !== 'unknown' && other.sex !== 'unknown' && person.sex !== other.sex) return []
    return [other]
  })
}

const partnersOf = (index: TreeIndex, id: PersonId): PersonId[] =>
  index.unionsOf(id).map((union) => (union.partnerA === id ? union.partnerB : union.partnerA))

const childrenOf = (index: TreeIndex, id: PersonId): PersonId[] =>
  index.linksOfParent(id).map((link) => link.childId)

/**
 * The people in `before` that a person added by the change may be. A similar name is not enough:
 * their years of birth must overlap, they must share a parent, or they must already be the same
 * person's partner or parent. A match counts as that relative when looking at the others.
 */
export const findTwins = async (
  before: TreeState,
  after: TreeState,
  search: NameSearch,
): Promise<Twin[]> => {
  const known = indexTree(before)
  const index = indexTree(after)
  const waiting = await Promise.all(
    addedPeople(before, after).map(async (added) => ({
      ...added,
      others: await namesakes(known, added.person, search),
    })),
  )
  const found = new Map<PersonId, PersonId>()
  const resolve = (id: PersonId) => found.get(id) ?? id
  let size: number
  do {
    size = found.size
    for (const { person, parents, others } of waiting) {
      if (found.has(person.id)) continue
      const theirParents = parents.map(resolve)
      const partners = partnersOf(index, person.id).map(resolve)
      const children = childrenOf(index, person.id).map(resolve)
      const twin = others.find(
        (other) =>
          !theirParents.includes(other.id) &&
          (known.linksOfChild(other.id).some((link) => theirParents.includes(link.parentId)) ||
            partnersOf(known, other.id).some((id) => partners.includes(id)) ||
            childrenOf(known, other.id).some((id) => children.includes(id)) ||
            yearsOverlap(after, person, other)),
      )
      if (twin) found.set(person.id, twin.id)
    }
  } while (found.size > size)
  return [...found].map(([newId, existingId]) => ({ newId, existingId }))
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
  // A link the family refuses, such as a third parent, still says who someone is meant to be.
  const claimed = { ...after, unions: { ...after.unions }, parentLinks: { ...after.parentLinks } }
  for (const change of changes) {
    if (change.op === 'addUnion') claimed.unions[change.draft.id] = change.draft
    if (change.op === 'addParentLink') claimed.parentLinks[change.draft.id] = change.draft
  }
  return findTwins(state, claimed, search)
}

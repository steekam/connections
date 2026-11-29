import type { ParentLinkId, PersonId, UnionId } from './ids'
import type { ParentLink, ParentLinkType, Person, TreeSettings, TreeState, Union } from './records'
import { DEFAULT_TREE_SETTINGS, SCHEMA_VERSION } from './records'

export const emptyTree = (title: string, settings: Partial<TreeSettings> = {}): TreeState => ({
  meta: {
    schemaVersion: SCHEMA_VERSION,
    title,
    settings: { ...DEFAULT_TREE_SETTINGS, ...settings },
  },
  persons: {},
  unions: {},
  parentLinks: {},
  places: {},
  sources: {},
  notes: {},
  media: {},
  sameAsLinks: {},
  profiles: {},
})

/** Link types that count as descent: they can form an ancestor cycle and make siblings. */
export const DESCENT_TYPES: ReadonlySet<ParentLinkType> = new Set([
  'biological',
  'adopted',
  'unknown',
])

/** Record values with string keys typed as ids. Object.values loses nothing here. */
export const valuesOf = <T>(record: Record<string, T>): T[] => Object.values(record)

/**
 * Lookup tables over the active part of a tree: records without a tombstone whose people
 * exist and are not removed. Build once per read; it does not track later changes.
 */
export interface TreeIndex {
  state: TreeState
  person: (id: PersonId) => Person | undefined
  linksOfChild: (id: PersonId) => ParentLink[]
  linksOfParent: (id: PersonId) => ParentLink[]
  unionsOf: (id: PersonId) => Union[]
  union: (id: UnionId) => Union | undefined
  link: (id: ParentLinkId) => ParentLink | undefined
}

const push = <K, V>(map: Map<K, V[]>, key: K, value: V): void => {
  const list = map.get(key)
  if (list) list.push(value)
  else map.set(key, [value])
}

export const isActivePerson = (state: TreeState, id: PersonId): boolean => {
  const person = state.persons[id]
  return person !== undefined && person.removed === undefined
}

export const indexTree = (state: TreeState): TreeIndex => {
  const byChild = new Map<PersonId, ParentLink[]>()
  const byParent = new Map<PersonId, ParentLink[]>()
  const byPartner = new Map<PersonId, Union[]>()
  for (const link of valuesOf(state.parentLinks)) {
    if (link.removed) continue
    if (!isActivePerson(state, link.childId) || !isActivePerson(state, link.parentId)) continue
    push(byChild, link.childId, link)
    push(byParent, link.parentId, link)
  }
  for (const union of valuesOf(state.unions)) {
    if (union.removed) continue
    if (!isActivePerson(state, union.partnerA) || !isActivePerson(state, union.partnerB)) continue
    push(byPartner, union.partnerA, union)
    if (union.partnerB !== union.partnerA) push(byPartner, union.partnerB, union)
  }
  return {
    state,
    person: (id) => (isActivePerson(state, id) ? state.persons[id] : undefined),
    linksOfChild: (id) => byChild.get(id) ?? [],
    linksOfParent: (id) => byParent.get(id) ?? [],
    unionsOf: (id) => byPartner.get(id) ?? [],
    union: (id) => {
      const union = state.unions[id]
      return union && !union.removed ? union : undefined
    },
    link: (id) => {
      const link = state.parentLinks[id]
      return link && !link.removed ? link : undefined
    },
  }
}

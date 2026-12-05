import {
  birthDate,
  childrenOf,
  deathDate,
  displayName,
  gregorianOf,
  indexTree,
  isMatchCandidate,
  isPresumedLiving,
  parentsOf,
  partnersOf,
  toInterval,
  DESCENT_TYPES,
  type FuzzyDate,
  type Person,
  type PersonRef,
  type PlaceId,
  type Sex,
  type TreeId,
  type TreeIndex,
  type TreeState,
} from '@tawi/domain'
import { nameWords } from '../normalise'
import type { MatchTree } from './types'
import { familyWords, givenWords, keySet, yearText, type Word } from './words'

/** A span of birth or death years. */
export interface Span {
  from: number
  to: number
  /** "before 1960" and "after 1960" cover a guessed window, so they never count against. */
  open: boolean
  text: string
}

export interface Relative {
  ref: PersonRef
  given: Word[]
  family: Word[]
  /** Keys by which this person's given names can meet another spelling. */
  keys: Set<number>
  sex: Sex
  birth: Span | undefined
  shown: string
}

export interface Profile {
  index: number
  ref: PersonRef
  tree: number
  given: Word[]
  family: Word[]
  sex: Sex
  birth: Span | undefined
  death: Span | undefined
  /** Normalised names of the places of birth and death, and of the places above them. */
  places: { own: Map<string, string>; above: Map<string, string> }
  parents: Relative[]
  partners: Relative[]
  children: Relative[]
  living: boolean
  shown: string
}

export const spanOf = (date: FuzzyDate | undefined, aboutWindowYears: number): Span | undefined => {
  if (!date) return undefined
  const interval = toInterval(date, { aboutWindowYears })
  if (!interval) return undefined
  return {
    from: gregorianOf(interval.earliest).y,
    to: gregorianOf(interval.latest).y,
    open: interval.openStart || interval.openEnd,
    text: yearText(date),
  }
}

const placesOf = (
  state: TreeState,
  person: Person,
): { own: Map<string, string>; above: Map<string, string> } => {
  const own = new Map<string, string>()
  const above = new Map<string, string>()
  const events = Object.values(person.events).filter(
    (e) => e.type === 'birth' || e.type === 'death',
  )
  for (const event of events) {
    let next: PlaceId | undefined = event.placeId
    const seen = new Set<PlaceId>()
    let first = true
    while (next !== undefined && !seen.has(next)) {
      seen.add(next)
      const place = state.places[next]
      if (!place) break
      for (const name of [place.name, ...place.altNames.map((a) => a.name)]) {
        const folded = nameWords(name).join(' ')
        if (folded) (first ? own : above).set(folded, place.name)
      }
      first = false
      next = place.parentPlaceId
    }
  }
  return { own, above }
}

export interface Profiles {
  list: Profile[]
  byKey: Map<string, Profile>
  indexes: Map<TreeId, TreeIndex>
}

export const buildProfiles = (trees: readonly MatchTree[], now: Date): Profiles => {
  const list: Profile[] = []
  const byKey = new Map<string, Profile>()
  const indexes = new Map<TreeId, TreeIndex>()
  trees.forEach((tree, treeNumber) => {
    const index = indexTree(tree.state)
    indexes.set(tree.treeId, index)
    const window = tree.state.meta.settings.aboutWindowYears
    const order = tree.state.meta.settings.nameOrder
    const relative = (person: Person): Relative => {
      const given = givenWords(person)
      return {
        ref: { treeId: tree.treeId, personId: person.id },
        given,
        family: familyWords(person),
        keys: keySet(given),
        sex: person.sex,
        birth: spanOf(birthDate(person), window),
        shown: displayName(person, order),
      }
    }
    for (const person of Object.values(tree.state.persons)) {
      if (!isMatchCandidate(person)) continue
      const ref = { treeId: tree.treeId, personId: person.id }
      const named = (p: Person) => !p.isPlaceholder && Object.keys(p.names).length > 0
      const profile: Profile = {
        index: list.length,
        ref,
        tree: treeNumber,
        given: givenWords(person),
        family: familyWords(person),
        sex: person.sex,
        birth: spanOf(birthDate(person), window),
        death: spanOf(deathDate(person), window),
        places: placesOf(tree.state, person),
        parents: parentsOf(index, person.id)
          .filter((p) => DESCENT_TYPES.has(p.link.type) && named(p.parent))
          .map((p) => relative(p.parent)),
        partners: partnersOf(index, person.id)
          .filter((p) => named(p.partner))
          .map((p) => relative(p.partner)),
        children: childrenOf(index, person.id)
          .filter((c) => DESCENT_TYPES.has(c.link.type) && named(c.child))
          .map((c) => relative(c.child)),
        living: isPresumedLiving(person, now, tree.state.meta.settings),
        shown: displayName(person, order),
      }
      list.push(profile)
      byKey.set(`${ref.treeId}/${ref.personId}`, profile)
    }
  })
  return { list, byKey, indexes }
}

import { dayNumberOf, toInterval, type DateSettings, type FuzzyDate } from './dates'
import {
  randomIds,
  type AccountId,
  type EventId,
  type IdSource,
  type IsoInstant,
  type MediaId,
  type NameId,
} from './ids'
import { formatName, type NameOrder, type PersonName } from './names'
import type {
  Citation,
  LifeEvent,
  LifeStatus,
  MediaRef,
  Person,
  Sex,
  TreeSettings,
} from './records'
import { DEFAULT_TREE_SETTINGS } from './records'

export interface PersonInput {
  /** The first name becomes the primary name unless primaryIndex says otherwise. */
  names: readonly PersonName[]
  primaryIndex?: number
  sex?: Sex
  gender?: string
  lifeStatus?: LifeStatus
  birth?: FuzzyDate
  death?: FuzzyDate
  events?: readonly LifeEvent[]
  facts?: Record<string, string>
  mediaRefs?: readonly MediaRef[]
  citations?: readonly Citation[]
  createdBy: AccountId
  createdAt: IsoInstant
}

export interface PlaceholderInput {
  sex?: Sex
  createdBy: AccountId
  createdAt: IsoInstant
}

/**
 * Builds a new person. A death date sets lifeStatus to 'deceased' unless given.
 * Throws RangeError when no name is given (use createPlaceholder for unnamed people).
 */
export const createPerson = (input: PersonInput, ids: IdSource = randomIds): Person => {
  if (input.names.length === 0) {
    throw new RangeError('a person needs at least one name; use createPlaceholder')
  }
  const primaryIndex = input.primaryIndex ?? 0
  if (primaryIndex < 0 || primaryIndex >= input.names.length) {
    throw new RangeError('primaryIndex is out of range')
  }
  const id = ids.next('person')
  const names: Record<NameId, PersonName> = {}
  let primaryNameId: NameId | undefined
  input.names.forEach((name, index) => {
    const nameId = ids.next('name')
    names[nameId] = name
    if (index === primaryIndex) primaryNameId = nameId
  })
  const events: Record<EventId, LifeEvent> = {}
  if (input.birth) events[ids.next('event')] = { type: 'birth', date: input.birth }
  if (input.death) events[ids.next('event')] = { type: 'death', date: input.death }
  for (const event of input.events ?? []) events[ids.next('event')] = event
  const mediaRefs: Record<MediaId, MediaRef> = {}
  for (const ref of input.mediaRefs ?? []) mediaRefs[ref.mediaId] = ref
  return {
    id,
    ...(primaryNameId ? { primaryNameId } : {}),
    ...(input.gender === undefined ? {} : { gender: input.gender }),
    names,
    sex: input.sex ?? 'unknown',
    lifeStatus: input.lifeStatus ?? (input.death ? 'deceased' : 'unknown'),
    events,
    facts: { ...input.facts },
    mediaRefs,
    citations: input.citations ?? [],
    isPlaceholder: false,
    createdBy: input.createdBy,
    createdAt: input.createdAt,
  }
}

/**
 * An unnamed stand-in for a parent nobody can name. Siblings who share the unknown parent
 * link to the same placeholder. Placeholders never take part in automatic matching.
 */
export const createPlaceholder = (input: PlaceholderInput, ids: IdSource = randomIds): Person => ({
  id: ids.next('person'),
  names: {},
  sex: input.sex ?? 'unknown',
  lifeStatus: 'unknown',
  events: {},
  facts: {},
  mediaRefs: {},
  citations: [],
  isPlaceholder: true,
  createdBy: input.createdBy,
  createdAt: input.createdAt,
})

export const primaryName = (person: Person): PersonName | undefined => {
  if (person.primaryNameId !== undefined) {
    const name = person.names[person.primaryNameId]
    if (name) return name
  }
  return Object.values(person.names)[0]
}

const PLACEHOLDER_LABEL: Record<Sex, string> = {
  female: 'Unknown mother',
  male: 'Unknown father',
  intersex: 'Unknown parent',
  unknown: 'Unknown parent',
}

/** Display name; placeholders read "Unknown father" etc., unnamed records read "No name". */
export const displayName = (person: Person, order: NameOrder = 'given-first'): string => {
  const name = primaryName(person)
  if (name) return formatName(name, order)
  return person.isPlaceholder ? PLACEHOLDER_LABEL[person.sex] : 'No name'
}

const eventsOfType = (person: Person, type: LifeEvent['type']): LifeEvent[] =>
  Object.values(person.events).filter((e) => e.type === type)

export const birthDate = (person: Person): FuzzyDate | undefined =>
  eventsOfType(person, 'birth')[0]?.date

export const deathDate = (person: Person): FuzzyDate | undefined =>
  eventsOfType(person, 'death')[0]?.date

export const hasDeathEvent = (person: Person): boolean => eventsOfType(person, 'death').length > 0

export const clanOf = (person: Person): string | undefined => person.facts['clan']

/**
 * Privacy rule (brief 21): living people and people of unknown status are treated as living,
 * unless a death is recorded or they were certainly born more than
 * `presumeDeceasedAfterYears` (default 100) years before `asOf`.
 */
export const isPresumedLiving = (
  person: Person,
  asOf: Date,
  settings: Pick<TreeSettings, 'presumeDeceasedAfterYears'> & DateSettings = DEFAULT_TREE_SETTINGS,
): boolean => {
  if (person.lifeStatus === 'deceased') return false
  if (person.lifeStatus === 'living') return true
  if (hasDeathEvent(person)) return false
  const birth = birthDate(person)
  const interval = birth ? toInterval(birth, settings) : undefined
  if (!interval || interval.openEnd) return true
  const cutoff = new Date(asOf)
  cutoff.setUTCFullYear(cutoff.getUTCFullYear() - settings.presumeDeceasedAfterYears)
  return interval.latest >= dayNumberOf(cutoff)
}

/** Placeholders and removed people are never offered as automatic match candidates (brief 13). */
export const isMatchCandidate = (person: Person): boolean =>
  !person.isPlaceholder && person.removed === undefined

/** The family's words for people and links (docs/brand/positioning.md). */
import {
  activeUnions,
  displayName,
  findRelationships,
  otherPartner,
  type ParentLinkType,
  type Person,
  type PersonId,
  type TreeIndex,
  type TreeState,
  type Union,
  type UnionKind,
  type UnionStatus,
} from '@tawi/domain'
import type { Refusal } from './tree-session'

export const nameOf = (state: TreeState, id: PersonId): string => {
  const person = state.persons[id]
  return person ? displayName(person, state.meta.settings.nameOrder) : 'Someone'
}

/** The name people use in a sentence: "Add a child of Kamau". */
export const shortName = (state: TreeState, id: PersonId): string => {
  const person = state.persons[id]
  const given = Object.values(person?.names ?? {})
    .flatMap((name) => name.parts)
    .find((part) => part.type === 'given')
  const primary = person?.primaryNameId ? person.names[person.primaryNameId] : undefined
  return primary?.parts.find((p) => p.type === 'given')?.value ?? given?.value ?? nameOf(state, id)
}

export const possessive = (name: string): string => `${name}’s`

const ORDINALS = [
  'first',
  'second',
  'third',
  'fourth',
  'fifth',
  'sixth',
  'seventh',
  'eighth',
  'ninth',
  'tenth',
]

export const ordinal = (rank: number): string => ORDINALS[rank - 1] ?? `number ${rank}`

export const partnerWord = (partner: Person, union: Pick<Union, 'kind'>): string => {
  if (union.kind === 'cohabitation') return 'partner'
  if (union.kind === 'engagement') return 'intended'
  if (partner.sex === 'female') return 'wife'
  return partner.sex === 'male' ? 'husband' : 'partner'
}

/** What the other person in `union` is to `personId`: "wife", or "second wife" of several. */
export const partnerTitle = (state: TreeState, personId: PersonId, union: Union): string => {
  const partner = state.persons[otherPartner(union, personId)]
  if (!partner) return 'partner'
  const unions = activeUnions(state, personId)
  const place = unions.findIndex((u) => u.id === union.id)
  const word = partnerWord(partner, union)
  return unions.length > 1 && place !== -1 ? `${ordinal(place + 1)} ${word}` : word
}

export const partnersHeading = (partners: Person[]): string => {
  const sexes = new Set(partners.map((p) => p.sex))
  const [one] = sexes
  const several = partners.length > 1
  if (sexes.size === 1 && one === 'female') return several ? 'Wives' : 'Wife'
  if (sexes.size === 1 && one === 'male') return several ? 'Husbands' : 'Husband'
  return several ? 'Partners' : 'Partner'
}

/**
 * What `id` is to the person holding the phone: "you", "your grandmother". Empty when the
 * phone does not know who that is, or knows no tie.
 */
export const relationToMe = (
  index: TreeIndex,
  meId: PersonId | undefined,
  id: PersonId,
): string => {
  if (!meId || !index.person(meId)) return ''
  if (meId === id) return 'you'
  const [closest] = findRelationships(index, meId, id, { maxRelationships: 1 }).relationships
  if (!closest) return ''
  return closest.kin.type === 'connected' ? 'in your family' : `your ${closest.label}`
}

export const UNION_KINDS: Record<UnionKind, string> = {
  'marriage-customary': 'Married, the traditional way',
  'marriage-religious': 'Married in church or mosque',
  'marriage-civil': 'Married at a government office',
  cohabitation: 'Living together',
  engagement: 'Engaged',
  unknown: 'Not sure',
}

export const UNION_STATUSES: Record<UnionStatus, string> = {
  ongoing: 'Still together',
  separated: 'Living apart',
  divorced: 'Divorced',
  widowed: 'One of them has died',
  annulled: 'The marriage was cancelled',
  unknown: 'Not sure',
}

export const LINK_TYPES: Record<ParentLinkType, string> = {
  biological: 'Born to them',
  adopted: 'Adopted',
  step: 'Step-child',
  foster: 'Foster child',
  guardian: 'They are the guardian',
  unknown: 'Not sure',
}

/** Why a change was refused, and what to do about it. */
export const explain = (state: TreeState, [first]: readonly Refusal[]): string => {
  const name = (id: PersonId) => shortName(state, id)
  switch (first?.code) {
    case 'missing-name':
      return 'Type a name first.'
    case 'invalid-date':
      return 'One of the dates does not exist. Check it.'
    case 'self-union':
    case 'self-parent':
      return 'A person cannot be linked to themselves. Choose someone else.'
    case 'too-many-biological-parents':
      return `${name(first.childId)} already has two birth parents. Choose another kind, such as step or adopted.`
    case 'duplicate-parent-link':
      return `${name(first.parentId)} is already a parent of ${name(first.childId)}.`
    case 'ancestor-cycle':
      return `That would make ${name(first.childId)} their own ancestor. Check who is the parent.`
    case 'blank-text':
      return 'Type something first.'
    case 'newer-schema':
      return 'This family was changed with a newer Tawi. Update the app to change it.'
    case 'needs-details':
      return 'You cannot see living people’s dates, places or notes, so you cannot change them.'
    default:
      return 'That did not work. Go back and try again.'
  }
}

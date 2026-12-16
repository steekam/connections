/** The family around one person, in the groups the list and the person page show. */
import {
  activeUnions,
  birthDate,
  childrenOf,
  householdsOf,
  otherPartner,
  parentsOf,
  siblingsOf,
  toInterval,
  validateTree,
  type ChildEntry,
  type ParentLinkType,
  type Person,
  type PersonId,
  type ReviewIssue,
  type SiblingKind,
} from '@tawi/domain'
import type { Family } from '../state/family'
import { partnersHeading, partnerTitle, shortName } from './words'

/** How a new parent is linked unless the keeper says otherwise: step once two birth parents are recorded. */
export const newParentType = (family: Family, id: PersonId): ParentLinkType =>
  parentsOf(family.index, id).filter((entry) => entry.link.type === 'biological').length >= 2
    ? 'step'
    : 'biological'

export type Relation = {
  id: PersonId
  /** What they are to the person in focus: "mother", "second wife". */
  role: string
  /** Show the role even when the tie to the phone's owner is known. */
  keepRole?: boolean
}

export type RelativeGroup = { key: string; title: string; people: Relation[] }

const bySex = (person: Person, female: string, male: string, other: string): string =>
  person.sex === 'female' ? female : person.sex === 'male' ? male : other

const typed = (word: string, type: ParentLinkType): string => {
  switch (type) {
    case 'adopted':
      return `adopted ${word}`
    case 'step':
      return `step-${word}`
    case 'foster':
      return `foster ${word}`
    case 'guardian':
      return word.includes('child') || /son|daughter/.test(word) ? 'ward' : 'guardian'
    case 'unknown':
      return `${word}, not sure how`
    default:
      return word
  }
}

export const parentRole = (parent: Person, type: ParentLinkType): string =>
  typed(bySex(parent, 'mother', 'father', 'parent'), type)

export const childRole = (child: Person, type: ParentLinkType): string =>
  typed(bySex(child, 'daughter', 'son', 'child'), type)

export const siblingRole = (sibling: Person, kind: SiblingKind): string => {
  const word = bySex(sibling, 'sister', 'brother', 'brother or sister')
  return kind === 'half' || kind === 'step' ? `${kind}-${word}` : word
}

export const relativeGroups = (family: Family, id: PersonId): RelativeGroup[] => {
  const { state, index } = family
  const born = (person: Person): number => {
    const date = birthDate(person)
    return (date && toInterval(date, state.meta.settings)?.earliest) ?? Infinity
  }
  const eldestFirst = (children: ChildEntry[]) =>
    [...children].sort((a, b) => born(a.child) - born(b.child))
  const childRelation = ({ child, link }: ChildEntry): Relation => ({
    id: child.id,
    role: childRole(child, link.type),
  })

  const unions = activeUnions(state, id)
  const partners = unions.map((union) => state.persons[otherPartner(union, id)]!)
  const households = householdsOf(index, id)
  const rank = (otherId: PersonId | undefined): number => {
    const at = partners.findIndex((p) => p.id === otherId)
    return at !== -1 ? at : otherId ? partners.length : partners.length + 1
  }

  const children = [...households]
    .sort((a, b) => rank(a.otherParent?.id) - rank(b.otherParent?.id))
    .map((household): RelativeGroup => {
      const other = household.otherParent
      const union = other && unions.find((u) => otherPartner(u, id) === other.id)
      const word = union && unions.length > 1 ? `, ${partnerTitle(state, id, union)}` : ''
      const alone = households.length === 1 ? 'Children' : 'Other children'
      return {
        key: `children-${other?.id ?? 'unknown'}`,
        title: other ? `Children with ${shortName(state, other.id)}${word}` : alone,
        people: eldestFirst(household.children).map(childRelation),
      }
    })

  const grandchildren = new Map<PersonId, Relation>()
  for (const { child } of childrenOf(index, id)) {
    for (const entry of eldestFirst(childrenOf(index, child.id))) {
      grandchildren.set(entry.child.id, {
        id: entry.child.id,
        role: bySex(entry.child, 'granddaughter', 'grandson', 'grandchild'),
      })
    }
  }

  const parents = parentsOf(index, id)

  /** Brothers and sisters, under their mother's house when there is more than one house. */
  const siblingGroups = (): RelativeGroup[] => {
    const siblings = siblingsOf(index, id).sort((x, y) => born(x.sibling) - born(y.sibling))
    const own = parents.find(({ parent }) => parent.sex === 'female')?.parent.id
    const motherOf = (siblingId: PersonId): PersonId | undefined => {
      const mothers = parentsOf(index, siblingId).filter(({ parent }) => parent.sex === 'female')
      return (mothers.find(({ parent }) => parent.id === own) ?? mothers[0])?.parent.id
    }
    const houses = new Map<PersonId | undefined, Relation[]>()
    for (const { sibling, kind } of siblings) {
      const key = motherOf(sibling.id)
      houses.set(key, [
        ...(houses.get(key) ?? []),
        { id: sibling.id, role: siblingRole(sibling, kind) },
      ])
    }
    if (houses.size <= 1) {
      return [
        { key: 'siblings', title: 'Brothers and sisters', people: [...houses.values()].flat() },
      ]
    }
    // Their own house first, then the others by the eldest child, as the list already runs.
    return [...houses]
      .sort(([a], [b]) => Number(b === own) - Number(a === own))
      .map(([mother, people]) => ({
        key: `siblings-${mother ?? 'unknown'}`,
        title: mother ? `${shortName(state, mother)}’s house` : 'Other brothers and sisters',
        people,
      }))
  }

  const groups: RelativeGroup[] = [
    {
      key: 'parents',
      title: parents.length === 1 ? 'Parent' : 'Parents',
      people: parents.map(({ parent, link }) => ({
        id: parent.id,
        role: parentRole(parent, link.type),
      })),
    },
    {
      key: 'partners',
      title: partnersHeading(partners),
      people: unions.map((union, at) => ({
        id: partners[at]!.id,
        role: partnerTitle(state, id, union),
        keepRole: unions.length > 1,
      })),
    },
    ...children,
    ...siblingGroups(),
    { key: 'grandchildren', title: 'Grandchildren', people: [...grandchildren.values()] },
  ]
  return groups.filter((group) => group.people.length > 0)
}

/** The "please check" cards still wanting an answer. */
export const openIssues = (family: Family): ReviewIssue[] =>
  validateTree(family.state, { asOf: new Date() }).filter(
    (issue) => !family.device.hidden.includes(issue.id),
  )

/** The people a card is about, so each can be opened and corrected. */
export const peopleInIssue = (family: Family, issue: ReviewIssue): PersonId[] => {
  const { state, index } = family
  const ids = issue.records.flatMap((record): PersonId[] => {
    switch (record.kind) {
      case 'person':
        return [record.id]
      case 'union': {
        const union = state.unions[record.id]
        return union ? [union.partnerA, union.partnerB] : []
      }
      case 'parentLink': {
        const link = state.parentLinks[record.id]
        return link ? [link.childId, link.parentId] : []
      }
      default:
        return []
    }
  })
  return [...new Set(ids)].filter((id) => index.person(id))
}

/** Puts words on the neighbourhood: what each card says, and who has relatives still hidden. */
import {
  childrenOf,
  parentsOf,
  personDetails,
  type PersonId,
  type TreeIndex,
  type TreeState,
} from '@tawi/domain'
import { lifeYears } from '../data/format'
import { nameOf, ordinal, partnerTitle, shortName } from '../data/words'
import {
  neighbourhood,
  tieOf,
  unionsInOrder,
  type FamilyGroup,
  type NeighbourhoodOptions,
} from './neighbourhood'
import type { ChartFamily, ChartModel, ChartPerson } from './types'

const TYPE_WORDS = {
  adopted: 'Adopted',
  step: 'Step-child',
  foster: 'Foster child',
  guardian: 'Ward',
  unknown: 'Parent not sure',
} as const

const NAMED_CHILDREN = 4

const capitalise = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)

const andList = (names: string[]): string =>
  names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`

const FAMILY_PARTS = new Set(['family', 'clan', 'patronymic', 'matronymic'])

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

export const chartModel = (
  state: TreeState,
  index: TreeIndex,
  options: NeighbourhoodOptions & { meId?: PersonId },
): ChartModel => {
  const { people, families, capped } = neighbourhood(state, index, options)
  const name = (id: PersonId) => shortName(state, id)
  const familyNames = (id: PersonId): string[] => {
    const person = state.persons[id]
    const primary = person?.primaryNameId ? person.names[person.primaryNameId] : undefined
    return (primary?.parts ?? []).filter((p) => p.type === 'family').map((p) => p.value)
  }

  const husbandFirst = (parents: PersonId[]) =>
    [...parents].sort(
      (a, b) => Number(state.persons[b]!.sex === 'male') - Number(state.persons[a]!.sex === 'male'),
    )

  /** Which parent the household is told from: the one with the most partnerships. */
  const hubOf = (family: FamilyGroup): PersonId | undefined => {
    const [hub] = [...family.parents].sort(
      (a, b) => index.unionsOf(b).length - index.unionsOf(a).length,
    )
    return hub && index.unionsOf(hub).length > 1 ? hub : undefined
  }

  const houseOf = (family: FamilyGroup, hub: PersonId | undefined): string | undefined => {
    if (!hub || !family.union) return undefined
    const at = unionsInOrder(state, index, hub).findIndex((u) => u.id === family.union!.id)
    return at === -1 ? undefined : `${capitalise(ordinal(at + 1))} house`
  }

  const placeAmong = (family: FamilyGroup, hub: PersonId | undefined): number => {
    if (!hub || !family.union) return Number.MAX_SAFE_INTEGER
    return unionsInOrder(state, index, hub).findIndex((u) => u.id === family.union!.id)
  }

  const chartFamilies = families
    .map((family) => ({ family, hub: hubOf(family) }))
    .sort((a, b) => placeAmong(a.family, a.hub) - placeAmong(b.family, b.hub))
    .map(({ family, hub }): ChartFamily => {
      const title = family.union
        ? hub && capitalise(partnerTitle(state, hub, family.union))
        : family.parents.length === 2
          ? 'Children together'
          : 'Other children'
      const house = houseOf(family, hub)
      return {
        id: family.id,
        parents: husbandFirst(family.parents),
        guessed:
          family.children.length > 1 &&
          family.children.some(({ id }) => personDetails(state, id).birth.date === undefined),
        ...(house ? { house } : {}),
        married: family.union !== undefined || family.parents.length === 1,
        ...(hub ? { hub } : {}),
        ...(title ? { title } : {}),
        children: family.children.map(({ id, links }) => ({
          id,
          tie: tieOf(links.map((link) => link.type)),
        })),
      }
    })

  const tagOf = (id: PersonId): string => {
    const links = parentsOf(index, id).map((entry) => entry.link)
    const other = links.filter((link) => link.type !== 'biological')
    const types = [...new Set(other.map((link) => link.type))]
    if (types.length === 0) return ''
    if (types.length > 1) return 'Not born to all parents'
    const word = TYPE_WORDS[types[0] as keyof typeof TYPE_WORDS]
    // Say whose, when the child was born to one parent and not to the other.
    return other.length < links.length && other.length === 1 && types[0] !== 'unknown'
      ? `${word} by ${name(other[0]!.parentId)}`
      : word
  }

  const hidden = (ids: PersonId[]) => new Set(ids.filter((id) => !people.has(id))).size

  const moreOf = (id: PersonId): string => {
    const parents = hidden(parentsOf(index, id).map((entry) => entry.parent.id))
    const children = hidden(childrenOf(index, id).map((entry) => entry.child.id))
    const partners = hidden(
      index.unionsOf(id).flatMap((u) => {
        const other = u.partnerA === id ? u.partnerB : u.partnerA
        return index.person(other) ? [other] : []
      }),
    )
    const kinds = [parents, children, partners].filter(Boolean).length
    if (kinds === 0) return ''
    if (kinds > 1) return `${parents + children + partners} relatives`
    if (parents) return count(parents, 'parent', 'parents')
    if (children) return count(children, 'child', 'children')
    return count(partners, 'partner', 'partners')
  }

  /** "Child of Ochieng and Akoth. Second wife of Ochieng." */
  const ties = (id: PersonId): string[] => {
    const parents = parentsOf(index, id)
      .map((entry) => entry.parent.id)
      .filter((parent) => people.has(parent))
    const partnerships = unionsInOrder(state, index, id).flatMap((union) => {
      const other = union.partnerA === id ? union.partnerB : union.partnerA
      return people.has(other)
        ? [`${capitalise(partnerTitle(state, other, union))} of ${name(other)}`]
        : []
    })
    const children = [...new Set(childrenOf(index, id).map((entry) => entry.child.id))].filter(
      (child) => people.has(child),
    )
    const listed = children.slice(0, NAMED_CHILDREN).map(name)
    if (children.length > NAMED_CHILDREN) listed.push(`${children.length - NAMED_CHILDREN} more`)
    return [
      parents.length ? `Child of ${andList(parents.map(name))}` : '',
      ...partnerships,
      children.length ? `Parent of ${andList(listed)}` : '',
    ].filter(Boolean)
  }

  /** The family name most people on the chart carry: the household's own. */
  const common = (() => {
    const tally = new Map<string, number>()
    for (const id of people.keys()) {
      for (const value of familyNames(id)) tally.set(value, (tally.get(value) ?? 0) + 1)
    }
    return [...tally].sort((a, b) => b[1] - a[1])[0]?.[0]
  })()

  /**
   * What is written between the name and the years. A family name only when it is not the
   * household's; a maiden or baptismal name is labelled as such.
   */
  const extras = (id: PersonId): string => {
    const person = state.persons[id]
    const primary = person?.primaryNameId ? person.names[person.primaryNameId] : undefined
    const parts = primary?.parts ?? []
    const words: string[] = []
    for (const part of parts) {
      if (part.type === 'maiden') words.push(`née ${part.value}`)
      else if (FAMILY_PARTS.has(part.type) && part.value !== common) words.push(part.value)
      else if (part.type === 'baptismal') words.push(`baptised ${part.value}`)
      else if (part.type === 'nickname') words.push(`“${part.value}”`)
    }
    return words.join(' · ')
  }

  const person = (id: PersonId, gen: number): ChartPerson => {
    const given = name(id)
    const full = nameOf(state, id)
    const details = personDetails(state, id)
    const years = lifeYears(details)
    const me = id === options.meId
    const tag = tagOf(id)
    const more = moreOf(id)
    return {
      id,
      given,
      rest: extras(id),
      years,
      deceased: details.death.date !== undefined || details.death.place !== undefined,
      spoken: `${[full, me ? 'You' : '', years, ...ties(id), tag].filter(Boolean).join('. ')}.`,
      gen,
      me,
      focus: id === options.focusId,
      ...(tag ? { tag } : {}),
      ...(more ? { more } : {}),
    }
  }

  return {
    focusId: options.focusId,
    people: [...people].map(([id, gen]) => person(id, gen)),
    families: chartFamilies,
    capped,
  }
}

/** Plain English for what the finder found (docs/brand/positioning.md). */
import {
  childrenOf,
  parentsOf,
  partnersOf,
  type CoupleCheck,
  type PathStep,
  type PersonId,
  type Relationship,
  type TreeIndex,
  type TreeState,
} from '@tawi/domain'
import { nameOf, partnerWord, shortName } from '../data/words'

export const listNames = (names: string[]): string =>
  names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`

/** First names, or full names when the two share a first name. */
export const pairNames = (state: TreeState, a: PersonId, b: PersonId): [string, string] => {
  const short: [string, string] = [shortName(state, a), shortName(state, b)]
  return short[0] === short[1] ? [nameOf(state, a), nameOf(state, b)] : short
}

/** What B is to A, as a sentence: "Omondi is your half-brother." */
export const verdictSentence = (
  state: TreeState,
  meId: PersonId | undefined,
  a: PersonId,
  b: PersonId,
  { kin, label }: Pick<Relationship, 'kin' | 'label'>,
): string => {
  const [first, second] = pairNames(state, a, b)
  const pair = a === meId ? `You and ${second}` : `${first} and ${second}`
  if (kin.type === 'connected') return `${pair} are connected through other family members.`
  // Some labels describe the pair and cannot follow "your".
  if (label.startsWith('married ')) return `${pair} were ${label}.`
  if (a === meId) return `${second} is your ${label}.`
  if (b === meId) return `You are ${first}’s ${label}.`
  return `${second} is ${first}’s ${label}.`
}

/** What the person at `step` is to the one before: "his mother", "your adopted son". */
export const stepWords = (
  state: TreeState,
  meId: PersonId | undefined,
  from: PersonId,
  step: PathStep,
): string => {
  const previous = state.persons[from]
  const next = state.persons[step.personId]!
  const owner =
    from === meId
      ? 'your'
      : previous?.sex === 'female'
        ? 'her'
        : previous?.sex === 'male'
          ? 'his'
          : 'their'
  const by = (female: string, male: string, other: string) =>
    next.sex === 'female' ? female : next.sex === 'male' ? male : other

  if (step.step === 'partner') {
    const union = step.unionId ? state.unions[step.unionId] : undefined
    return `${owner} ${partnerWord(next, union ?? { kind: 'unknown' })}`
  }
  const word =
    step.step === 'parent' ? by('mother', 'father', 'parent') : by('daughter', 'son', 'child')
  switch (step.linkType) {
    case 'adopted':
      return `${owner} ${step.step === 'parent' ? 'adoptive' : 'adopted'} ${word}`
    case 'step':
      return `${owner} step-${word}`
    case 'foster':
      return `${owner} foster ${word}`
    case 'guardian':
      return step.step === 'parent' ? `${owner} guardian` : `${owner} ward`
    case 'unknown':
      return `${owner} ${word} (not confirmed)`
    default:
      return `${owner} ${word}`
  }
}

/** Who a blood relationship runs through, and whether it is only half. */
export const ancestorLines = (state: TreeState, { kin, routes }: Relationship): string[] => {
  if (kin.type !== 'blood' || kin.up === 0 || kin.down === 0) return []
  const ancestors = routes.flatMap((route) => route.ancestors)
  const names = listNames(ancestors.map((id) => nameOf(state, id)))
  const lines = [`${ancestors.length > 1 ? 'Shared ancestors' : 'Shared ancestor'}: ${names}.`]
  if (kin.halfness === 'half') lines.push('Half: their families come from different partners.')
  if (kin.halfness === 'unknown') {
    lines.push('This may be a half relation: another parent is not recorded.')
  }
  return lines
}

export const percent = (r: number): string => {
  const value = r * 100
  if (value === 0) return '0%'
  if (value < 0.1) return 'less than 0.1%'
  return `${Number(value.toFixed(value < 1 ? 2 : 1))}%`
}

export const coupleHeadline = ({ verdict, headline }: CoupleCheck): string =>
  verdict === 'not-closely-related' ? 'Not closely related' : headline

const generationCount = (count: number): string =>
  count === 0 ? 'no generations' : count === 1 ? '1 generation' : `${count} generations`

/** How far back each side is recorded, so nobody reads "no link found" as proof. */
export const howFarBack = (first: string, a: number, second: string, b: number): string => {
  const mine = first === 'You' ? 'Your family here goes' : `${first}’s family here goes`
  return `${mine} back ${generationCount(a)}. ${second}’s goes back ${generationCount(b)}. Older links are unknown.`
}

export const clanLine = (
  { status, first, second }: CoupleCheck['clan'],
  [a, b]: [string, string],
): string => {
  if (status === 'same') {
    return `Same clan: both are ${first}. Some families do not allow marriage within a clan. Ask your elders.`
  }
  if (status === 'different') return `Different clans: ${a} is ${first}, ${b} is ${second}.`
  const missing = [first ? '' : a, second ? '' : b].filter(Boolean)
  return `No clan is recorded for ${listNames(missing)}, so clans cannot be compared.`
}

/** "child of Ochieng Odhiambo and Akoth": what tells two people of one name apart. */
export const familyWords = (state: TreeState, index: TreeIndex, id: PersonId): string => {
  const named = (ids: PersonId[]) => listNames(ids.map((other) => nameOf(state, other)))
  const by = (female: string, male: string, other: string) => {
    const sex = state.persons[id]?.sex
    return sex === 'female' ? female : sex === 'male' ? male : other
  }
  // Step, foster and guardian parents are left to the person's own page.
  const parents = parentsOf(index, id)
    .filter(({ link }) => ['biological', 'adopted', 'unknown'].includes(link.type))
    .map(({ parent }) => parent.id)
  if (parents.length > 0) return `child of ${named([...new Set(parents)])}`
  const partners = partnersOf(index, id).map(({ partner }) => partner.id)
  if (partners.length > 0) return `${by('wife', 'husband', 'partner')} of ${named(partners)}`
  const children = childrenOf(index, id).map(({ child }) => child.id)
  if (children.length === 0) return ''
  return `${by('mother', 'father', 'parent')} of ${named(children.slice(0, 2))}`
}

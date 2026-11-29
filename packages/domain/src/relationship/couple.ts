import type { PersonId } from '../ids'
import { clanOf } from '../person'
import type { TreeIndex } from '../tree'
import { findRelationships, pairName } from './find'
import { englishNamer } from './naming/english'
import type { FinderOptions, Relationship, RelationshipReport } from './types'

/** r of third cousins. Anything this close or closer is "related". */
export const CLOSE_RELATIVE_R = 1 / 128

export type CoupleVerdict =
  | 'same-person'
  | 'related'
  /** Adoptive, step, foster or guardian family with no close blood tie. */
  | 'related-not-by-blood'
  /** No close blood tie in what these trees show; it does not mean "not related". */
  | 'not-closely-related'

export interface ClanCheck {
  /** Separate from genetic closeness: some customs forbid marriage within a clan. */
  status: 'same' | 'different' | 'unknown'
  first?: string
  second?: string
}

export interface CoupleCheck {
  verdict: CoupleVerdict
  /** The one line to show first: "Related: second cousins". English. */
  headline: string
  /** Coefficient of relationship; multiply by 100 for the percentage. */
  r: number
  rUpperBound: number
  /** Blood relationships, closest first, including any too distant to change the verdict. */
  blood: Relationship[]
  /** Marriage, step and foster ties. */
  other: Relationship[]
  /** A shared ancestor is recorded, however distant. */
  commonAncestorFound: boolean
  /** Some blood relationship relies on an unconfirmed parent link. */
  unconfirmed: boolean
  clan: ClanCheck
  generations: { first: number; second: number }
  truncated: boolean
  conflicts: PersonId[]
}

const foldClan = (value: string): string =>
  value
    .normalize('NFD')
    .toLowerCase()
    .replace(/[^\p{Letter}\p{Number}]/gu, '')

const compareClans = (index: TreeIndex, a: PersonId, b: PersonId): ClanCheck => {
  const [first, second] = [a, b].map((id) => {
    const person = index.person(id)
    return (person && clanOf(person)?.trim()) || undefined
  })
  const status =
    first && second ? (foldClan(first) === foldClan(second) ? 'same' : 'different') : 'unknown'
  return { status, ...(first ? { first } : {}), ...(second ? { second } : {}) }
}

const isSocialFamily = ({ kin }: Relationship): boolean =>
  (kin.type === 'blood' && kin.adopted) ||
  kin.type === 'step' ||
  kin.type === 'foster' ||
  kin.type === 'guardian'

const verdictOf = (
  report: RelationshipReport,
  genetic: Relationship[],
): [CoupleVerdict, Relationship | undefined] => {
  if (report.from === report.to) return ['same-person', undefined]
  const lineal = genetic.find((rel) => rel.kin.up === 0 || rel.kin.down === 0)
  if (genetic[0] && (lineal || report.rUpperBound >= CLOSE_RELATIVE_R)) {
    return ['related', genetic[0]]
  }
  const social = report.relationships.find(isSocialFamily)
  if (social) return ['related-not-by-blood', social]
  return ['not-closely-related', undefined]
}

/**
 * "Are we related?" for two people who plan to marry: a verdict first, then the numbers.
 * Asking both people to opt in is the caller's job.
 */
export const checkCouple = (
  index: TreeIndex,
  a: PersonId,
  b: PersonId,
  options: Omit<FinderOptions, 'namer'> = {},
): CoupleCheck => {
  const report = findRelationships(index, a, b, { ...options, namer: englishNamer })
  const blood = report.relationships.filter((rel) => rel.kin.type === 'blood')
  const genetic = blood.filter((rel) => rel.r > 0)
  const [verdict, closest] = verdictOf(report, genetic)
  const headline = {
    'same-person': () => 'This is the same person',
    related: () => `Related: ${closest ? pairName(index, closest) : ''}`,
    'related-not-by-blood': () =>
      `Not related by blood: ${closest ? pairName(index, closest) : ''}`,
    'not-closely-related': () => 'Not closely related',
  }[verdict]()
  return {
    verdict,
    headline,
    r: report.r,
    rUpperBound: report.rUpperBound,
    blood,
    other: report.relationships.filter(
      (rel) => rel.kin.type !== 'blood' && rel.kin.type !== 'self',
    ),
    commonAncestorFound: blood.length > 0,
    unconfirmed: blood.some((rel) => rel.kin.unconfirmed),
    clan: compareClans(index, a, b),
    generations: { first: report.generations.from, second: report.generations.to },
    truncated: report.truncated,
    conflicts: report.conflicts,
  }
}

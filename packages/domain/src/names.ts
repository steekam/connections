import { Schema } from 'effect'
import { FuzzyDate } from './dates'

export const NamePartType = Schema.Literals([
  'given',
  'family',
  'clan',
  'patronymic',
  'matronymic',
  'baptismal',
  'nickname',
  'maiden',
  'honorific',
  'particle',
  'generation',
  'other',
])
export type NamePartType = typeof NamePartType.Type

export const NamePart = Schema.Struct({ type: NamePartType, value: Schema.String })
export type NamePart = typeof NamePart.Type

export const NameKind = Schema.Literals([
  'birth',
  'married',
  'baptismal',
  'religious',
  'nickname',
  'alias',
  'clan',
  'initiation',
  'other',
])
export type NameKind = typeof NameKind.Type

export const NameOrder = Schema.Literals(['given-first', 'family-first', 'as-written'])
export type NameOrder = typeof NameOrder.Type

/** One name a person is known by. A person can hold many. */
export const PersonName = Schema.Struct({
  /** Ordered as written. */
  parts: Schema.Array(NamePart),
  kind: NameKind,
  /** ISO 15924, e.g. 'Latn', 'Ethi'. */
  script: Schema.optionalKey(Schema.String),
  /** BCP 47, e.g. 'ki', 'sw'. */
  lang: Schema.optionalKey(Schema.String),
  displayOrder: Schema.optionalKey(NameOrder),
  validFrom: Schema.optionalKey(FuzzyDate),
  validTo: Schema.optionalKey(FuzzyDate),
})
export type PersonName = typeof PersonName.Type

export interface SimpleNameInput {
  given?: string
  family?: string
  clan?: string
  baptismal?: string
  nickname?: string
  /** Family name at birth, when a later married name differs. */
  maiden?: string
}

const SIMPLE_ORDER: (keyof SimpleNameInput)[] = [
  'baptismal',
  'given',
  'nickname',
  'maiden',
  'family',
  'clan',
]

/**
 * Builds a name from labelled parts, e.g. `personName({ given: 'Wanjiru', family: 'Kamau' })`.
 * Blank parts are skipped. Throws RangeError if every part is blank.
 */
export const personName = (
  input: SimpleNameInput,
  kind: NameKind = 'birth',
  extra: Omit<PersonName, 'parts' | 'kind'> = {},
): PersonName => {
  const parts: NamePart[] = []
  for (const type of SIMPLE_ORDER) {
    const value = input[type]?.trim()
    if (value) parts.push({ type, value })
  }
  if (parts.length === 0) throw new RangeError('a name needs at least one non-blank part')
  return { parts, kind, ...extra }
}

export const nameParts = (name: PersonName, type: NamePartType): string[] =>
  name.parts.filter((p) => p.type === type).map((p) => p.value)

const FAMILY_TYPES: ReadonlySet<NamePartType> = new Set([
  'family',
  'maiden',
  'clan',
  'patronymic',
  'matronymic',
])

/** Renders a name for display. 'as-written' keeps the stored order. */
export const formatName = (name: PersonName, order: NameOrder = 'given-first'): string => {
  const effective = name.displayOrder ?? order
  const values = (parts: readonly NamePart[]) => parts.map((p) => p.value)
  if (effective === 'as-written') return values(name.parts).join(' ')
  const family = name.parts.filter((p) => FAMILY_TYPES.has(p.type))
  const rest = name.parts.filter((p) => !FAMILY_TYPES.has(p.type))
  const ordered = effective === 'family-first' ? [...family, ...rest] : [...rest, ...family]
  return values(ordered).join(' ')
}

export const isBlankName = (name: PersonName): boolean =>
  name.parts.every((p) => p.value.trim() === '')

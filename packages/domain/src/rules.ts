import { isValidFuzzyDate, type FuzzyDate } from './dates'
import type { ParentLinkId, PersonId, UnionId } from './ids'
import { isBlankName } from './names'
import type { ParentLink, Person, TreeState, Union } from './records'
import { wouldCreateCycle } from './graph'
import { DESCENT_TYPES, indexTree, isActivePerson, valuesOf } from './tree'

/** Why a command refused. Commands never write a record that breaks one of these. */
export type RuleViolation =
  | { code: 'missing-name'; personId: PersonId }
  | { code: 'bad-primary-name'; personId: PersonId }
  | { code: 'duplicate-life-event'; personId: PersonId; event: 'birth' | 'death' }
  | { code: 'invalid-date'; recordId: string; field: string }
  | { code: 'unknown-person'; personId: PersonId }
  | { code: 'self-union'; personId: PersonId }
  | { code: 'invalid-rank'; recordId: string }
  | { code: 'self-parent'; personId: PersonId }
  | { code: 'too-many-biological-parents'; childId: PersonId }
  | { code: 'duplicate-parent-link'; childId: PersonId; parentId: PersonId }
  | { code: 'ancestor-cycle'; childId: PersonId; parentId: PersonId }
  | { code: 'union-mismatch'; linkId: ParentLinkId }
  | { code: 'unknown-record'; recordId: string }
  | { code: 'record-in-use'; recordId: string }
  | { code: 'blank-text'; recordId: string; field: string }
  | { code: 'place-cycle'; recordId: string }
  | { code: 'duplicate-id'; recordId: string }
  | { code: 'source-not-enabled'; source: string }

export const MAX_BIOLOGICAL_PARENTS = 2

const dateFields = (recordId: string, fields: [string, FuzzyDate | undefined][]): RuleViolation[] =>
  fields.flatMap(([field, date]) =>
    date && !isValidFuzzyDate(date) ? [{ code: 'invalid-date' as const, recordId, field }] : [],
  )

export const checkPerson = (person: Person): RuleViolation[] => {
  const out: RuleViolation[] = []
  const names = Object.values(person.names)
  if (!person.isPlaceholder && names.every(isBlankName)) {
    out.push({ code: 'missing-name', personId: person.id })
  }
  if (
    names.length > 0 &&
    (person.primaryNameId === undefined || !person.names[person.primaryNameId])
  ) {
    out.push({ code: 'bad-primary-name', personId: person.id })
  }
  const events = Object.values(person.events)
  for (const type of ['birth', 'death'] as const) {
    if (events.filter((e) => e.type === type).length > 1) {
      out.push({ code: 'duplicate-life-event', personId: person.id, event: type })
    }
  }
  out.push(
    ...dateFields(
      person.id,
      events.map((e, i): [string, FuzzyDate | undefined] => [`events[${i}].date`, e.date]),
    ),
  )
  return out
}

const checkRank = (recordId: string, rank: number | undefined): RuleViolation[] =>
  rank === undefined || (Number.isInteger(rank) && rank >= 1)
    ? []
    : [{ code: 'invalid-rank', recordId }]

export const checkUnion = (state: TreeState, union: Union): RuleViolation[] => {
  const out: RuleViolation[] = []
  if (union.partnerA === union.partnerB) out.push({ code: 'self-union', personId: union.partnerA })
  for (const id of [union.partnerA, union.partnerB]) {
    if (!isActivePerson(state, id)) out.push({ code: 'unknown-person', personId: id })
  }
  out.push(...checkRank(union.id, union.rankForA), ...checkRank(union.id, union.rankForB))
  out.push(
    ...dateFields(union.id, [
      ['start', union.start],
      ['end', union.end],
    ]),
  )
  return out
}

/** A removed union still counts: it only stops grouping the children. */
export const unionHasPartner = (state: TreeState, unionId: UnionId, partner: PersonId): boolean => {
  const union = state.unions[unionId]
  return union !== undefined && (union.partnerA === partner || union.partnerB === partner)
}

/** Checks a parent link against the tree it would join (ignoring any stored copy of itself). */
export const checkParentLink = (state: TreeState, link: ParentLink): RuleViolation[] => {
  const out: RuleViolation[] = []
  if (link.childId === link.parentId) return [{ code: 'self-parent', personId: link.childId }]
  for (const id of [link.childId, link.parentId]) {
    if (!isActivePerson(state, id)) out.push({ code: 'unknown-person', personId: id })
  }
  if (out.length > 0) return out
  const others = valuesOf(state.parentLinks).filter(
    (l) => !l.removed && l.id !== link.id && l.childId === link.childId,
  )
  if (
    link.type === 'biological' &&
    others.filter((l) => l.type === 'biological' && isActivePerson(state, l.parentId)).length >=
      MAX_BIOLOGICAL_PARENTS
  ) {
    out.push({ code: 'too-many-biological-parents', childId: link.childId })
  }
  if (others.some((l) => l.parentId === link.parentId && l.type === link.type)) {
    out.push({ code: 'duplicate-parent-link', childId: link.childId, parentId: link.parentId })
  }
  if (DESCENT_TYPES.has(link.type)) {
    const without = { ...state, parentLinks: { ...state.parentLinks } }
    delete without.parentLinks[link.id]
    if (wouldCreateCycle(indexTree(without), link.childId, link.parentId)) {
      out.push({ code: 'ancestor-cycle', childId: link.childId, parentId: link.parentId })
    }
  }
  if (link.unionId !== undefined && !unionHasPartner(state, link.unionId, link.parentId)) {
    out.push({ code: 'union-mismatch', linkId: link.id })
  }
  out.push(
    ...dateFields(link.id, [
      ['start', link.start],
      ['end', link.end],
    ]),
  )
  return out
}

import {
  certainlyBefore,
  dayNumberOf,
  isValidFuzzyDate,
  toInterval,
  type DateInterval,
  type FuzzyDate,
} from './dates'
import type { PersonId, PlaceId } from './ids'
import { birthDate, deathDate, displayName, hasDeathEvent } from './person'
import type { ParentLink, Person, RecordRef, TreeState } from './records'
import { checkPerson, checkUnion, MAX_BIOLOGICAL_PARENTS, unionHasPartner } from './rules'
import { DESCENT_TYPES, indexTree, isActivePerson, valuesOf, type TreeIndex } from './tree'

export type ReviewIssueKind =
  | 'missing-name'
  | 'bad-primary-name'
  | 'duplicate-life-event'
  | 'invalid-date'
  | 'death-before-birth'
  | 'living-with-death'
  | 'living-implausibly-old'
  | 'self-union'
  | 'union-missing-partner'
  | 'union-end-before-start'
  | 'union-after-death'
  | 'invalid-rank'
  | 'self-parent'
  | 'link-missing-person'
  | 'too-many-biological-parents'
  | 'duplicate-parent-link'
  | 'ancestor-cycle'
  | 'parent-too-young'
  | 'older-than-ancestor'
  | 'parent-died-before-birth'
  | 'union-mismatch'
  | 'place-cycle'
  | 'missing-place'
  | 'same-as-missing-person'

/**
 * A "please review" card. Issues are computed locally after each sync and never stored in the
 * tree; fixing the data makes the issue disappear on every device. `id` is stable for the same
 * problem so the UI can remember dismissals.
 */
export interface ReviewIssue {
  id: string
  kind: ReviewIssueKind
  records: RecordRef[]
  /** Plain words for the "Needs review" list. */
  message: string
}

export interface ValidateOptions {
  asOf: Date
}

/** People marked living who were born longer ago than this are flagged. */
export const IMPLAUSIBLE_AGE_YEARS = 120
/** A parent born less than this many years before the child is flagged. */
export const MIN_PARENT_AGE_YEARS = 12
/** A father may die this many days before his child is born. */
const POSTHUMOUS_DAYS = 300

const DAYS_PER_YEAR = 365.2425

/** `detail` separates two problems of one kind on the same records, e.g. two bad dates. */
const issue = (
  kind: ReviewIssueKind,
  records: RecordRef[],
  message: string,
  detail?: string,
): ReviewIssue => ({
  id: [
    kind,
    records
      .map((r) => r.id)
      .sort()
      .join(','),
    ...(detail ? [detail] : []),
  ].join(':'),
  kind,
  records,
  message,
})

const personRef = (id: PersonId): RecordRef => ({ kind: 'person', id })

/** Iterative Tarjan: strongly connected components with more than one node, or a self loop. */
const findCycles = (nodes: PersonId[], edges: (id: PersonId) => PersonId[]): PersonId[][] => {
  const indexOf = new Map<PersonId, number>()
  const low = new Map<PersonId, number>()
  const onStack = new Set<PersonId>()
  const stack: PersonId[] = []
  const cycles: PersonId[][] = []
  let counter = 0
  for (const root of nodes) {
    if (indexOf.has(root)) continue
    const work: { node: PersonId; next: number; targets: PersonId[] }[] = []
    const enter = (node: PersonId) => {
      indexOf.set(node, counter)
      low.set(node, counter)
      counter++
      stack.push(node)
      onStack.add(node)
      work.push({ node, next: 0, targets: edges(node) })
    }
    enter(root)
    while (work.length > 0) {
      const frame = work[work.length - 1]
      if (!frame) break
      if (frame.next < frame.targets.length) {
        const target = frame.targets[frame.next++]
        if (target === undefined) continue
        if (!indexOf.has(target)) enter(target)
        else if (onStack.has(target)) {
          low.set(frame.node, Math.min(low.get(frame.node) ?? 0, indexOf.get(target) ?? 0))
        }
        continue
      }
      work.pop()
      const parent = work[work.length - 1]
      if (parent)
        low.set(parent.node, Math.min(low.get(parent.node) ?? 0, low.get(frame.node) ?? 0))
      if (low.get(frame.node) === indexOf.get(frame.node)) {
        const component: PersonId[] = []
        let member: PersonId | undefined
        do {
          member = stack.pop()
          if (member === undefined) break
          onStack.delete(member)
          component.push(member)
        } while (member !== frame.node)
        const selfLoop = component.length === 1 && edges(frame.node).includes(frame.node)
        if (component.length > 1 || selfLoop) cycles.push(component)
      }
    }
  }
  return cycles
}

const interval = (state: TreeState, date: FuzzyDate | undefined): DateInterval | undefined =>
  date ? toInterval(date, state.meta.settings) : undefined

const personIssues = (state: TreeState, person: Person, asOf: Date): ReviewIssue[] => {
  const name = displayName(person, state.meta.settings.nameOrder)
  const ref = [personRef(person.id)]
  const out: ReviewIssue[] = []
  for (const v of checkPerson(person)) {
    switch (v.code) {
      case 'missing-name':
        out.push(
          issue('missing-name', ref, `A person has no name. Please add one or mark them unknown.`),
        )
        break
      case 'bad-primary-name':
        out.push(
          issue('bad-primary-name', ref, `${name} has no main name chosen. Please pick one.`),
        )
        break
      case 'duplicate-life-event':
        out.push(
          issue(
            'duplicate-life-event',
            ref,
            `${name} has more than one ${v.event} recorded. Please keep the right one.`,
            v.event,
          ),
        )
        break
      case 'invalid-date':
        out.push(
          issue(
            'invalid-date',
            ref,
            `${name} has a date that does not exist. Please check it.`,
            v.field,
          ),
        )
        break
    }
  }
  const birth = interval(state, birthDate(person))
  const death = interval(state, deathDate(person))
  if (birth && death && certainlyBefore(death, birth)) {
    out.push(
      issue(
        'death-before-birth',
        ref,
        `${name} died before they were born. Please check the dates.`,
      ),
    )
  }
  if (person.lifeStatus === 'living' && hasDeathEvent(person)) {
    out.push(issue('living-with-death', ref, `${name} is marked living but has a death recorded.`))
  }
  if (person.lifeStatus === 'living' && birth) {
    const cutoff = new Date(asOf)
    cutoff.setUTCFullYear(cutoff.getUTCFullYear() - IMPLAUSIBLE_AGE_YEARS)
    if (!birth.openEnd && birth.latest < dayNumberOf(cutoff)) {
      out.push(
        issue(
          'living-implausibly-old',
          ref,
          `${name} is marked living but was born over ${IMPLAUSIBLE_AGE_YEARS} years ago.`,
        ),
      )
    }
  }
  return out
}

const placeIssues = (state: TreeState): ReviewIssue[] => {
  const out: ReviewIssue[] = []
  const reported = new Set<PlaceId>()
  for (const place of valuesOf(state.places)) {
    if (place.parentPlaceId === undefined) continue
    if (!state.places[place.parentPlaceId]) {
      out.push(
        issue(
          'missing-place',
          [{ kind: 'place', id: place.id }],
          `${place.name} is inside a place that is missing.`,
        ),
      )
      continue
    }
    const seen = new Set<PlaceId>([place.id])
    let current = state.places[place.parentPlaceId]
    while (current) {
      if (seen.has(current.id)) {
        if (!reported.has(current.id)) {
          const loop = [...seen].map((id) => ({ kind: 'place' as const, id }))
          for (const id of seen) reported.add(id)
          out.push(
            issue(
              'place-cycle',
              loop,
              `${place.name} ends up inside itself. Please fix its region.`,
            ),
          )
        }
        break
      }
      seen.add(current.id)
      current =
        current.parentPlaceId === undefined ? undefined : state.places[current.parentPlaceId]
    }
  }
  return out
}

interface Forebear {
  id: PersonId
  distance: number
  /** Every link on the way is birth or adoption. Step, foster and guardian links are softer. */
  descent: boolean
  /** The link from the child to this person, when they are a parent. */
  link: ParentLink
}

/** Everyone above `childId`, through every link type, nearest first. */
const forebears = (index: TreeIndex, childId: PersonId): Forebear[] => {
  const found = new Map<PersonId, Forebear>()
  const walk = (descentOnly: boolean) => {
    const seen = new Set<PersonId>([childId])
    let level: { id: PersonId; first: ParentLink | undefined }[] = [
      { id: childId, first: undefined },
    ]
    for (let distance = 1; level.length > 0; distance++) {
      const next: typeof level = []
      for (const { id, first } of level) {
        for (const link of index.linksOfChild(id)) {
          if (descentOnly && !DESCENT_TYPES.has(link.type)) continue
          if (seen.has(link.parentId)) continue
          seen.add(link.parentId)
          const via = first ?? link
          if (descentOnly || !found.has(link.parentId)) {
            found.set(link.parentId, {
              id: link.parentId,
              distance,
              descent: descentOnly,
              link: via,
            })
          }
          next.push({ id: link.parentId, first: via })
        }
      }
      level = next
    }
  }
  walk(false)
  walk(true)
  return [...found.values()].toSorted((a, b) => a.distance - b.distance)
}

const aboveWord = (forebear: Forebear, sex: Person['sex'] | undefined): string => {
  const female = sex === 'female'
  const male = sex === 'male'
  if (!forebear.descent) {
    if (forebear.distance > 1) return 'ancestor through a step, foster or guardian link'
    return { step: 'stepparent', foster: 'foster parent', guardian: 'guardian' }[
      forebear.link.type as 'step'
    ]
  }
  const pick = (f: string, m: string, other: string) => (female ? f : male ? m : other)
  if (forebear.distance === 1) return pick('mother', 'father', 'parent')
  if (forebear.distance === 2) return pick('grandmother', 'grandfather', 'grandparent')
  if (forebear.distance === 3)
    return pick('great-grandmother', 'great-grandfather', 'great-grandparent')
  return 'ancestor'
}

/**
 * Age problems between each person and every ancestor, through every link type: older than an
 * ancestor, born when a parent was under 12, born after a parent died. A date range counts only
 * when it cannot overlap the other: "about 1950" never raises one. Each pair is judged on its own
 * links, so a father with children by several wives is checked once per child and mother.
 */
export const ageIssues = (state: TreeState): ReviewIssue[] => {
  const index = indexTree(state)
  const out: ReviewIssue[] = []
  const nameOf = (id: PersonId): string => {
    const person = state.persons[id]
    return person ? displayName(person, state.meta.settings.nameOrder) : 'someone'
  }
  for (const child of valuesOf(state.persons)) {
    if (child.removed) continue
    const childBirth = interval(state, birthDate(child))
    if (!childBirth) continue
    for (const forebear of forebears(index, child.id)) {
      const person = index.person(forebear.id)
      if (!person) continue
      const birth = interval(state, birthDate(person))
      const refs = [personRef(child.id), personRef(forebear.id)]
      const word = aboveWord(forebear, person.sex)
      if (birth && certainlyBefore(childBirth, birth)) {
        out.push(
          issue(
            'older-than-ancestor',
            [
              ...refs,
              ...(forebear.distance === 1
                ? [{ kind: 'parentLink' as const, id: forebear.link.id }]
                : []),
            ],
            `${nameOf(child.id)} would be older than their ${word}, ${nameOf(forebear.id)}. Please check the dates or the link.`,
          ),
        )
        continue
      }
      if (
        forebear.distance === 1 &&
        forebear.descent &&
        birth &&
        !childBirth.openEnd &&
        !birth.openStart &&
        childBirth.latest - birth.earliest < MIN_PARENT_AGE_YEARS * DAYS_PER_YEAR
      ) {
        out.push(
          issue(
            'parent-too-young',
            [{ kind: 'parentLink', id: forebear.link.id }, ...refs],
            `${nameOf(forebear.id)} was under ${MIN_PARENT_AGE_YEARS} when ${nameOf(child.id)} was born. Please check the dates or the link.`,
          ),
        )
      }
      const death = forebear.distance === 1 ? interval(state, deathDate(person)) : undefined
      const margin = person.sex === 'female' ? 0 : POSTHUMOUS_DAYS
      if (
        death &&
        !death.openEnd &&
        !childBirth.openStart &&
        death.latest + margin < childBirth.earliest
      ) {
        out.push(
          issue(
            'parent-died-before-birth',
            [{ kind: 'parentLink', id: forebear.link.id }, ...refs],
            `${nameOf(forebear.id)} died before ${nameOf(child.id)} was born. Please check the dates or the link.`,
          ),
        )
      }
    }
  }
  return out
}

/** Age problems that `after` has and `before` did not: what a change is about to cause. */
export const newAgeIssues = (before: TreeState, after: TreeState): ReviewIssue[] => {
  const known = new Set(ageIssues(before).map((found) => found.id))
  return ageIssues(after).filter((found) => !known.has(found.id))
}

/**
 * Runs every merge check on a tree and returns "please review" issues. It never throws on bad
 * data and never changes or drops records: a merged state that breaks a rule (three birth
 * parents after two offline edits, a cycle) is reported for a person to fix.
 */
export const validateTree = (state: TreeState, options: ValidateOptions): ReviewIssue[] => {
  const out: ReviewIssue[] = []
  const index = indexTree(state)
  const nameOf = (id: PersonId): string => {
    const person = state.persons[id]
    return person ? displayName(person, state.meta.settings.nameOrder) : 'someone'
  }
  const activePersons = valuesOf(state.persons).filter((p) => !p.removed)
  for (const person of activePersons) out.push(...personIssues(state, person, options.asOf))

  for (const union of valuesOf(state.unions)) {
    if (union.removed) continue
    const refs: RecordRef[] = [{ kind: 'union', id: union.id }]
    const pair = `${nameOf(union.partnerA)} and ${nameOf(union.partnerB)}`
    for (const v of checkUnion(state, union)) {
      if (v.code === 'self-union') {
        out.push(
          issue('self-union', refs, `A partnership joins ${nameOf(union.partnerA)} to themselves.`),
        )
      } else if (v.code === 'unknown-person') {
        out.push(
          issue(
            'union-missing-partner',
            [...refs, personRef(v.personId)],
            `A partnership of ${pair} points to someone who was removed.`,
          ),
        )
      } else if (v.code === 'invalid-rank') {
        out.push(
          issue(
            'invalid-rank',
            refs,
            `The order of the partnership of ${pair} is not a whole number.`,
          ),
        )
      } else if (v.code === 'invalid-date') {
        out.push(
          issue(
            'invalid-date',
            refs,
            `The partnership of ${pair} has a date that does not exist.`,
            v.field,
          ),
        )
      }
    }
    const start = interval(state, union.start)
    const end = interval(state, union.end)
    if (start && end && certainlyBefore(end, start)) {
      out.push(
        issue('union-end-before-start', refs, `The partnership of ${pair} ends before it starts.`),
      )
    }
    if (start) {
      for (const id of [union.partnerA, union.partnerB]) {
        const person = state.persons[id]
        const death = person ? interval(state, deathDate(person)) : undefined
        if (death && certainlyBefore(death, start)) {
          out.push(
            issue(
              'union-after-death',
              [...refs, personRef(id)],
              `The partnership of ${pair} starts after ${nameOf(id)} died.`,
            ),
          )
        }
      }
    }
  }

  const activeLinks = valuesOf(state.parentLinks).filter((l) => !l.removed)
  const linksByChild = new Map<PersonId, typeof activeLinks>()
  for (const link of activeLinks) {
    const refs: RecordRef[] = [{ kind: 'parentLink', id: link.id }]
    if (link.childId === link.parentId) {
      out.push(
        issue('self-parent', refs, `${nameOf(link.childId)} is recorded as their own parent.`),
      )
      continue
    }
    const missing = [link.childId, link.parentId].filter((id) => !isActivePerson(state, id))
    if (missing.length > 0) {
      out.push(
        issue(
          'link-missing-person',
          [...refs, ...missing.map(personRef)],
          `A parent link of ${nameOf(link.childId)} points to someone who was removed.`,
        ),
      )
      continue
    }
    const list = linksByChild.get(link.childId)
    if (list) list.push(link)
    else linksByChild.set(link.childId, [link])
    if (link.unionId !== undefined && !unionHasPartner(state, link.unionId, link.parentId)) {
      out.push(
        issue(
          'union-mismatch',
          refs,
          `${nameOf(link.childId)} is placed in a partnership that ${nameOf(link.parentId)} is not part of.`,
        ),
      )
    }
    for (const field of ['start', 'end'] as const) {
      const date = link[field]
      if (date && !isValidFuzzyDate(date)) {
        out.push(
          issue(
            'invalid-date',
            refs,
            `A parent link of ${nameOf(link.childId)} has a date that does not exist.`,
            field,
          ),
        )
      }
    }
  }

  for (const [childId, links] of linksByChild) {
    const biological = links.filter((l) => l.type === 'biological')
    if (biological.length > MAX_BIOLOGICAL_PARENTS) {
      out.push(
        issue(
          'too-many-biological-parents',
          [
            personRef(childId),
            ...biological.map((l) => ({ kind: 'parentLink' as const, id: l.id })),
          ],
          `${nameOf(childId)} has ${biological.length} birth parents recorded. Please check which are right.`,
        ),
      )
    }
    const seen = new Map<string, typeof links>()
    for (const link of links) {
      const key = `${link.parentId}|${link.type}`
      seen.set(key, [...(seen.get(key) ?? []), link])
    }
    for (const dupes of seen.values()) {
      const first = dupes[0]
      if (dupes.length > 1 && first) {
        out.push(
          issue(
            'duplicate-parent-link',
            dupes.map((l) => ({ kind: 'parentLink' as const, id: l.id })),
            `${nameOf(first.parentId)} is linked to ${nameOf(childId)} twice. Please remove one.`,
          ),
        )
      }
    }
  }

  const ids = activePersons.map((p) => p.id)
  for (const cycle of findCycles(ids, (id) =>
    index
      .linksOfChild(id)
      .filter((l) => DESCENT_TYPES.has(l.type))
      .map((l) => l.parentId),
  )) {
    const names = cycle.map(nameOf).join(', ')
    out.push(
      issue(
        'ancestor-cycle',
        cycle.map(personRef),
        `${names} are recorded as each other's ancestors. Please fix the parent links.`,
      ),
    )
  }

  out.push(...ageIssues(state))
  out.push(...placeIssues(state))

  for (const link of valuesOf(state.sameAsLinks)) {
    if (link.removed) continue
    if (!isActivePerson(state, link.localPersonId)) {
      out.push(
        issue(
          'same-as-missing-person',
          [{ kind: 'sameAsLink', id: link.id }],
          `A link to another family's tree points to someone who was removed.`,
        ),
      )
    }
  }
  return out
}

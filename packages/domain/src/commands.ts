import { Result } from 'effect'
import type { AccountId, IsoInstant, ParentLinkId, PersonId, UnionId } from './ids'
import type {
  ParentLink,
  ParentLinkPatch,
  ParentLinkType,
  Person,
  PersonPatch,
  RecordKind,
  SameAsLink,
  Tombstone,
  TreeState,
  Union,
  UnionPatch,
} from './records'
import { checkParentLink, checkPerson, checkUnion, type RuleViolation } from './rules'

export type CommandResult = Result.Result<TreeState, RuleViolation[]>

const refuse = (violations: RuleViolation[]): CommandResult => Result.fail(violations)

/** Applies a patch: absent or undefined keys stay, null clears. */
const patched = <T extends object>(current: T, patch: object): T => {
  const next = new Map<string, unknown>(Object.entries(current))
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) next.delete(key)
    else if (value !== undefined) next.set(key, value)
  }
  return Object.fromEntries(next) as T
}

const exists = (state: TreeState, id: string): boolean =>
  id in state.persons || id in state.unions || id in state.parentLinks || id in state.sameAsLinks

export const addPerson = (state: TreeState, person: Person): CommandResult => {
  if (exists(state, person.id)) return refuse([{ code: 'duplicate-id', recordId: person.id }])
  const violations = checkPerson(person)
  if (violations.length > 0) return refuse(violations)
  return Result.succeed({ ...state, persons: { ...state.persons, [person.id]: person } })
}

export const editPerson = (state: TreeState, id: PersonId, patch: PersonPatch): CommandResult => {
  const current = state.persons[id]
  if (!current) return refuse([{ code: 'unknown-record', recordId: id }])
  const { names, events, facts, mediaRefs, ...fields } = patch
  const next: Person = {
    ...patched(current, fields),
    names: patched(current.names, names ?? {}),
    events: patched(current.events, events ?? {}),
    facts: patched(current.facts, facts ?? {}),
    mediaRefs: patched(current.mediaRefs, mediaRefs ?? {}),
  }
  // Two phones can each have added a birth. That is for the person to sort out ("Please check"),
  // so only an edit that adds another one is refused.
  const violations = checkPerson(next).filter(
    (v) =>
      v.code !== 'duplicate-life-event' ||
      countEvents(next, v.event) > countEvents(current, v.event),
  )
  if (violations.length > 0) return refuse(violations)
  return Result.succeed({ ...state, persons: { ...state.persons, [id]: next } })
}

const countEvents = (person: Person, type: 'birth' | 'death'): number =>
  Object.values(person.events).filter((event) => event.type === type).length

export const addUnion = (state: TreeState, union: Union): CommandResult => {
  if (exists(state, union.id)) return refuse([{ code: 'duplicate-id', recordId: union.id }])
  const violations = checkUnion(state, union)
  if (violations.length > 0) return refuse(violations)
  return Result.succeed({ ...state, unions: { ...state.unions, [union.id]: union } })
}

export const editUnion = (state: TreeState, id: UnionId, patch: UnionPatch): CommandResult => {
  const current = state.unions[id]
  if (!current) return refuse([{ code: 'unknown-record', recordId: id }])
  const next = patched(current, patch)
  const violations = checkUnion(state, next)
  if (violations.length > 0) return refuse(violations)
  return Result.succeed({ ...state, unions: { ...state.unions, [id]: next } })
}

export const addParentLink = (state: TreeState, link: ParentLink): CommandResult => {
  if (exists(state, link.id)) return refuse([{ code: 'duplicate-id', recordId: link.id }])
  const violations = checkParentLink(state, link)
  if (violations.length > 0) return refuse(violations)
  return Result.succeed({ ...state, parentLinks: { ...state.parentLinks, [link.id]: link } })
}

export const editParentLink = (
  state: TreeState,
  id: ParentLinkId,
  patch: ParentLinkPatch,
): CommandResult => {
  const current = state.parentLinks[id]
  if (!current) return refuse([{ code: 'unknown-record', recordId: id }])
  const next = patched(current, patch)
  const violations = checkParentLink(state, next)
  if (violations.length > 0) return refuse(violations)
  return Result.succeed({ ...state, parentLinks: { ...state.parentLinks, [id]: next } })
}

export const changeLinkType = (state: TreeState, id: ParentLinkId, type: ParentLinkType) =>
  editParentLink(state, id, { type })

const entomb = <K extends string, T extends { removed?: Tombstone }>(
  records: Readonly<Record<K, T>>,
  matches: (record: T) => boolean,
  tombstone: Tombstone,
): Record<K, T> => {
  const out: Record<string, T> = { ...records }
  for (const [key, record] of Object.entries<T>(records)) {
    if (!record.removed && matches(record)) out[key] = { ...record, removed: tombstone }
  }
  return out
}

/**
 * Soft delete: the record stays with a tombstone so concurrent edits never dangle. Removing a
 * person also tombstones their unions, parent links and same-person links.
 */
export const removeRecord = (
  state: TreeState,
  kind: RecordKind,
  id: string,
  tombstone: Tombstone,
): CommandResult => {
  switch (kind) {
    case 'person': {
      const record = state.persons[id as PersonId]
      if (!record) break
      return Result.succeed({
        ...state,
        persons: { ...state.persons, [record.id]: { ...record, removed: tombstone } },
        unions: entomb(state.unions, (u) => u.partnerA === id || u.partnerB === id, tombstone),
        parentLinks: entomb(
          state.parentLinks,
          (l) => l.childId === id || l.parentId === id,
          tombstone,
        ),
        sameAsLinks: entomb(state.sameAsLinks, (l) => l.localPersonId === id, tombstone),
      })
    }
    case 'union': {
      const record = state.unions[id as UnionId]
      if (!record) break
      return Result.succeed({
        ...state,
        unions: { ...state.unions, [record.id]: { ...record, removed: tombstone } },
      })
    }
    case 'parentLink': {
      const record = state.parentLinks[id as ParentLinkId]
      if (!record) break
      return Result.succeed({
        ...state,
        parentLinks: { ...state.parentLinks, [record.id]: { ...record, removed: tombstone } },
      })
    }
  }
  return refuse([{ code: 'unknown-record', recordId: id }])
}

const without = <T extends { removed?: Tombstone }>(record: T): T => {
  const { removed: _removed, ...rest } = record
  return rest as T
}

const sameStamp = (a: Tombstone | undefined, b: Tombstone): boolean =>
  a !== undefined && a.at === b.at && a.by === b.by

/**
 * Brings back a removed record ("Recently removed"). Restoring a person also brings back the
 * unions and parent links that went with them, except any that now break a rule: those stay
 * removed.
 */
export const restoreRecord = (state: TreeState, kind: RecordKind, id: string): CommandResult => {
  switch (kind) {
    case 'person': {
      const record = state.persons[id as PersonId]
      const stamp = record?.removed
      if (!record || !stamp) break
      let next: TreeState = {
        ...state,
        persons: { ...state.persons, [record.id]: without(record) },
      }
      const keep = (result: CommandResult) => {
        if (Result.isSuccess(result)) next = result.success
      }
      for (const union of Object.values<Union>(state.unions)) {
        const touches = union.partnerA === id || union.partnerB === id
        if (touches && sameStamp(union.removed, stamp)) keep(restoreRecord(next, 'union', union.id))
      }
      for (const link of Object.values<ParentLink>(state.parentLinks)) {
        const touches = link.childId === id || link.parentId === id
        if (touches && sameStamp(link.removed, stamp)) {
          keep(restoreRecord(next, 'parentLink', link.id))
        }
      }
      for (const link of Object.values<SameAsLink>(state.sameAsLinks)) {
        if (link.localPersonId === id && sameStamp(link.removed, stamp)) {
          next = { ...next, sameAsLinks: { ...next.sameAsLinks, [link.id]: without(link) } }
        }
      }
      return Result.succeed(next)
    }
    case 'union': {
      const record = state.unions[id as UnionId]
      if (!record?.removed) break
      const restored = without(record)
      const violations = checkUnion(state, restored)
      if (violations.length > 0) return refuse(violations)
      return Result.succeed({ ...state, unions: { ...state.unions, [record.id]: restored } })
    }
    case 'parentLink': {
      const record = state.parentLinks[id as ParentLinkId]
      if (!record?.removed) break
      const restored = without(record)
      const violations = checkParentLink(state, restored)
      if (violations.length > 0) return refuse(violations)
      return Result.succeed({
        ...state,
        parentLinks: { ...state.parentLinks, [record.id]: restored },
      })
    }
  }
  return refuse([{ code: 'unknown-record', recordId: id }])
}

export const addSameAsLink = (state: TreeState, link: SameAsLink): CommandResult => {
  if (exists(state, link.id)) return refuse([{ code: 'duplicate-id', recordId: link.id }])
  if (!(link.localPersonId in state.persons)) {
    return refuse([{ code: 'unknown-person', personId: link.localPersonId }])
  }
  return Result.succeed({ ...state, sameAsLinks: { ...state.sameAsLinks, [link.id]: link } })
}

export type Step = (state: TreeState) => CommandResult

/** Runs steps in order, all or nothing. */
export const chain = (state: TreeState, steps: readonly Step[]): CommandResult => {
  let current = state
  for (const step of steps) {
    const result = step(current)
    if (Result.isFailure(result)) return result
    current = result.success
  }
  return Result.succeed(current)
}

/** "Add a child": the new person plus one link per parent, all or nothing. */
export const addChild = (state: TreeState, child: Person, links: ParentLink[]): CommandResult => {
  if (links.some((l) => l.childId !== child.id)) {
    return refuse([{ code: 'unknown-person', personId: child.id }])
  }
  return chain(state, [
    (s) => addPerson(s, child),
    ...links.map((l) => (s: TreeState) => addParentLink(s, l)),
  ])
}

/** "Add a partner": the new person plus the union, all or nothing. */
export const addPartner = (state: TreeState, partner: Person, union: Union): CommandResult =>
  chain(state, [(s) => addPerson(s, partner), (s) => addUnion(s, union)])

export interface LinkDraft {
  id: ParentLinkId
  type?: ParentLinkType
  unionId?: UnionId
}

/** A parent link with the defaults the editor uses: confirmed, no citations. */
export const parentLink = (
  childId: PersonId,
  parentId: PersonId,
  draft: LinkDraft,
): ParentLink => ({
  id: draft.id,
  childId,
  parentId,
  type: draft.type ?? 'biological',
  ...(draft.unionId ? { unionId: draft.unionId } : {}),
  confidence: 'confirmed',
  citations: [],
})

/**
 * Links several siblings to one placeholder parent (brief 13): "these children have the same
 * father, but we don't know his name". The placeholder must already be in the tree.
 */
export const shareUnknownParent = (
  state: TreeState,
  placeholderId: PersonId,
  children: { childId: PersonId; linkId: ParentLinkId; type?: ParentLinkType }[],
): CommandResult =>
  chain(
    state,
    children.map(
      ({ childId, linkId, type }) =>
        (s: TreeState) =>
          addParentLink(
            s,
            parentLink(childId, placeholderId, { id: linkId, type: type ?? 'biological' }),
          ),
    ),
  )

export const tombstone = (by: AccountId, at: IsoInstant): Tombstone => ({ by, at })

export interface UnionDraft {
  id: UnionId
  kind?: Union['kind']
  status?: Union['status']
  start?: Union['start']
  end?: Union['end']
  rankForA?: number
  rankForB?: number
}

/** A union with the editor's defaults: kind and status unknown, no citations. */
export const createUnion = (partnerA: PersonId, partnerB: PersonId, draft: UnionDraft): Union => {
  const { id, kind, status, ...rest } = draft
  return {
    id,
    partnerA,
    partnerB,
    kind: kind ?? 'unknown',
    status: status ?? 'unknown',
    citations: [],
    ...rest,
  }
}

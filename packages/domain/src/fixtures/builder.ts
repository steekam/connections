import { Result } from 'effect'
import {
  addParentLink,
  addPerson,
  addUnion,
  createUnion,
  parentLink,
  type CommandResult,
} from '../commands'
import type { FuzzyDate } from '../dates'
import {
  asId,
  seededIds,
  type AccountId,
  type PersonId,
  type SeededIds,
  type UnionId,
} from '../ids'
import { personName, type NameKind, type SimpleNameInput } from '../names'
import { createPerson, createPlaceholder } from '../person'
import type {
  LifeStatus,
  ParentLinkType,
  PersonName,
  Sex,
  TreeState,
  UnionKind,
  UnionStatus,
} from '../index'
import { emptyTree } from '../tree'

export const FIXTURE_ACCOUNT: AccountId = asId('account', '0000000000000000000000000A')
export const FIXTURE_INSTANT = '2026-11-28T00:00:00Z'
/** "Today" for fixtures, so living-status rules give stable answers. */
export const FIXTURE_AS_OF = new Date('2026-11-28T00:00:00Z')

export interface Fixture {
  state: TreeState
  /** People by a short label used in tests, e.g. people.ochieng. */
  people: Record<string, PersonId>
  unions: Record<string, UnionId>
}

export interface PersonOptions {
  sex?: Sex
  birth?: FuzzyDate
  death?: FuzzyDate
  lifeStatus?: LifeStatus
  clan?: string
  /** Further names, e.g. a married or baptismal name. */
  otherNames?: { input: SimpleNameInput; kind: NameKind }[]
}

export interface UnionOptions {
  kind?: UnionKind
  status?: UnionStatus
  start?: FuzzyDate
  end?: FuzzyDate
  rankForA?: number
  rankForB?: number
}

const must = (result: CommandResult, what: string): TreeState => {
  if (Result.isFailure(result)) {
    throw new Error(`fixture is invalid at ${what}: ${JSON.stringify(result.failure)}`)
  }
  return result.success
}

/** Builds a fixture through the real commands, so every fixture passes the hard rules. */
export const familyBuilder = (title: string, seed: number) => {
  const ids: SeededIds = seededIds(seed)
  let state = emptyTree(title)
  const people: Record<string, PersonId> = {}
  const unions: Record<string, UnionId> = {}
  const stamp = { createdBy: FIXTURE_ACCOUNT, createdAt: FIXTURE_INSTANT }

  const person = (label: string, name: SimpleNameInput, options: PersonOptions = {}): PersonId => {
    const names: PersonName[] = [
      personName(name),
      ...(options.otherNames ?? []).map((n) => personName(n.input, n.kind)),
    ]
    const record = createPerson(
      {
        names,
        ...stamp,
        ...(options.sex ? { sex: options.sex } : {}),
        ...(options.birth ? { birth: options.birth } : {}),
        ...(options.death ? { death: options.death } : {}),
        ...(options.lifeStatus ? { lifeStatus: options.lifeStatus } : {}),
        ...(options.clan ? { facts: { clan: options.clan } } : {}),
      },
      ids,
    )
    state = must(addPerson(state, record), label)
    people[label] = record.id
    return record.id
  }

  const placeholder = (label: string, sex: Sex = 'unknown'): PersonId => {
    const record = createPlaceholder({ sex, ...stamp }, ids)
    state = must(addPerson(state, record), label)
    people[label] = record.id
    return record.id
  }

  const union = (label: string, a: PersonId, b: PersonId, options: UnionOptions = {}): UnionId => {
    const record = createUnion(a, b, { id: ids.next('union'), ...options })
    state = must(addUnion(state, record), label)
    unions[label] = record.id
    return record.id
  }

  const link = (
    child: PersonId,
    parent: PersonId,
    type: ParentLinkType = 'biological',
    unionId?: UnionId,
  ): void => {
    const record = parentLink(child, parent, {
      id: ids.next('parentLink'),
      type,
      ...(unionId ? { unionId } : {}),
    })
    state = must(addParentLink(state, record), `link ${child} → ${parent}`)
  }

  /** Links a child to both partners of a union (biological unless a type is given). */
  const childOf = (
    child: PersonId,
    unionId: UnionId,
    type: ParentLinkType = 'biological',
  ): void => {
    const record = state.unions[unionId]
    if (!record) throw new Error(`fixture: unknown union ${unionId}`)
    link(child, record.partnerA, type, unionId)
    link(child, record.partnerB, type, unionId)
  }

  return {
    ids,
    person,
    placeholder,
    union,
    link,
    childOf,
    build: (): Fixture => ({ state, people: { ...people }, unions: { ...unions } }),
  }
}

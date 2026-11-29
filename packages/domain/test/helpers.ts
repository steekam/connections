import {
  createPerson,
  createPlaceholder,
  emptyTree,
  personName,
  seededIds,
  type FuzzyDate,
  type Person,
  type Sex,
} from '../src/index'
import { FIXTURE_ACCOUNT, FIXTURE_INSTANT } from '../src/fixtures'

export const ids = seededIds(9001)
export const by = FIXTURE_ACCOUNT
export const at = FIXTURE_INSTANT
export const tomb = { by, at }

export const person = (
  given: string,
  extra: { sex?: Sex; birth?: FuzzyDate; death?: FuzzyDate } = {},
): Person =>
  createPerson({ names: [personName({ given })], createdBy: by, createdAt: at, ...extra }, ids)

export const placeholder = (sex: Sex = 'male'): Person =>
  createPlaceholder({ sex, createdBy: by, createdAt: at }, ids)

export const tree = () => emptyTree('Test')

export const unwrap = <T, E>(result: { ok: true; value: T } | { ok: false; error: E }): T => {
  if (!result.ok) throw new Error(`expected ok, got ${JSON.stringify(result.error)}`)
  return result.value
}

export const codes = <E extends { code: string }>(
  result: { ok: true } | { ok: false; error: E[] },
): string[] => (result.ok ? [] : result.error.map((e) => e.code))

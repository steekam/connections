/**
 * Redaction before any sink sees data. Attributes are an allow-list of keys with primitive values
 * of a known shape. No free text: a string must match its key's pattern or one of its allowed
 * values, and anything shaped like an id is refused even if the key is allowed.
 */
import { countLabels, durationLabelValues, sizeLabels } from './bucket'
import { breadcrumbKinds, outcomes, swUpdateStages, type ErrorType } from './names'
import type { Attrs, Breadcrumb, Primitive } from './types'

const name = /^[A-Za-z][\w.-]{0,63}$/
const route = /^\/[\w/:*.-]{0,127}$|^other$/

type Rule =
  | { readonly kind: 'name' }
  | { readonly kind: 'route' }
  | { readonly kind: 'enum'; readonly values: readonly string[] }
  | { readonly kind: 'int'; readonly min: number; readonly max: number }
  | { readonly kind: 'flag' }

const oneOf = (...values: readonly string[]): Rule => ({ kind: 'enum', values })

/** The only keys that may appear on an event, span, timing or error. */
export const attributeRules = {
  route: { kind: 'route' },
  screen: { kind: 'route' },
  method: oneOf('GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'),
  status: { kind: 'int', min: 100, max: 599 },
  code: { kind: 'name' },
  kind: { kind: 'name' },
  type: { kind: 'name' },
  action: { kind: 'name' },
  step: { kind: 'name' },
  reason: { kind: 'name' },
  outcome: oneOf(...outcomes),
  lock: oneOf('passkey', 'password'),
  update: oneOf(...swUpdateStages),
  store: oneOf('d1', 'r2', 'do'),
  /** Which part of the system produced the record. */
  origin: oneOf('phone', 'api', 'treesync'),
  attempt: { kind: 'int', min: 0, max: 99 },
  duration: oneOf(...durationLabelValues),
  size: oneOf(...sizeLabels),
  count: oneOf(...countLabels),
  queue: oneOf(...countLabels),
  online: { kind: 'flag' },
  retry: { kind: 'flag' },
} as const satisfies Record<string, Rule>

export type AttributeKey = keyof typeof attributeRules

/** A ULID, UUID or any long run of letters and digits: what an account or tree id looks like. */
export const looksLikeId = (value: string): boolean =>
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(value) ||
  /[0-9a-f]{16,}/i.test(value) ||
  /[A-Za-z0-9]{25,}/.test(value) ||
  /@/.test(value)

const accepts = (rule: Rule, value: unknown): value is Primitive => {
  switch (rule.kind) {
    case 'flag':
      return typeof value === 'boolean'
    case 'int':
      return (
        typeof value === 'number' &&
        Number.isInteger(value) &&
        value >= rule.min &&
        value <= rule.max
      )
    case 'enum':
      return typeof value === 'string' && rule.values.includes(value)
    case 'name':
      return typeof value === 'string' && name.test(value) && !looksLikeId(value)
    case 'route':
      return typeof value === 'string' && route.test(value) && !looksLikeId(value)
  }
}

const isRuleKey = (key: string): key is AttributeKey => Object.hasOwn(attributeRules, key)

export interface Redacted {
  readonly attrs: Attrs
  /** Keys that were removed, so tests and the dev console can see what a call site got wrong. */
  readonly dropped: readonly string[]
}

export const redactAttrs = (input: object | undefined): Redacted => {
  const attrs: Record<string, Primitive> = {}
  const dropped: string[] = []
  for (const [key, value] of Object.entries(input ?? {})) {
    if (value === undefined) continue
    if (isRuleKey(key) && accepts(attributeRules[key], value)) attrs[key] = value
    else dropped.push(key)
  }
  return { attrs, dropped }
}

/** Event, span and timing names: lower-case words, dots, dashes and underscores. */
export const validName = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-z][a-z0-9_.-]{0,47}$/.test(value)

export const validRelease = (value: unknown): value is string =>
  typeof value === 'string' && /^([0-9a-f]{7,40}|dev|unknown)$/.test(value)

export const validFingerprint = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{8}$/.test(value)

/** `file:line:column` in one of our own bundle files. */
export const validFrame = (value: unknown): value is string =>
  typeof value === 'string' && /^(assets\/)?[A-Za-z0-9_.-]{1,80}\.js:\d{1,7}:\d{1,7}$/.test(value)

export const validBreadcrumb = (value: Breadcrumb): boolean =>
  breadcrumbKinds.includes(value.kind) &&
  (value.kind === 'screen'
    ? route.test(value.name) && !looksLikeId(value.name)
    : name.test(value.name) && !looksLikeId(value.name))

export type { ErrorType }

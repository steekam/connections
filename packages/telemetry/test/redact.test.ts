import { describe, expect, test } from 'vitest'
import { redactAttrs, validBreadcrumb, validName } from '../src/redact'

const ULID = '01J9ZK3Q7M8N4P5R6S7T8V9W0X'
const UUID = '3f2b8c1e-5d4a-4e7b-9a10-2c6d8e0f1a2b'

describe('attributes are an allow-list of keys with plain values', () => {
  test('keeps allow-listed keys with the right shape', () => {
    expect(
      redactAttrs({
        route: '/api/trees/:treeId/members',
        method: 'GET',
        status: 503,
        code: 'RateLimited',
        outcome: 'refused',
        duration: 'lt250ms',
        count: '11-100',
        online: true,
        attempt: 2,
      }),
    ).toEqual({
      attrs: {
        route: '/api/trees/:treeId/members',
        method: 'GET',
        status: 503,
        code: 'RateLimited',
        outcome: 'refused',
        duration: 'lt250ms',
        count: '11-100',
        online: true,
        attempt: 2,
      },
      dropped: [],
    })
  })

  test.each([
    ['an unknown key', { name: 'Amina' }],
    ['an account id key', { accountId: ULID }],
    ['a tree id key', { treeId: ULID }],
    ['free text under an allowed key', { code: 'Amina Wanjiru could not open the tree' }],
    ['a ULID under an allowed key', { code: ULID }],
    ['a UUID under an allowed key', { step: UUID }],
    ['a long hex run', { reason: 'a1b2c3d4e5f6a7b8c9d0' }],
    ['an email', { code: 'amina@example.com' }],
    ['an id inside a route', { route: `/family/person/${ULID}` }],
    ['a path that is not a template', { route: '/family/person/Amina Wanjiru' }],
    ['a number that is not an int', { status: 503.5 }],
    ['a status out of range', { status: 99 }],
    ['an unknown outcome', { outcome: 'it went wrong for Amina' }],
    ['an object', { code: { nested: 'x' } }],
    ['an exact duration', { duration: '1234ms' }],
    ['a string where a flag belongs', { online: 'yes' }],
  ])('drops %s', (_, input) => {
    const { attrs, dropped } = redactAttrs(input)
    expect(attrs).toEqual({})
    expect(dropped).toEqual(Object.keys(input))
  })

  test('keeps the good keys when others are dropped', () => {
    const { attrs, dropped } = redactAttrs({ route: '/api/health', note: 'Amina', status: 200 })
    expect(attrs).toEqual({ route: '/api/health', status: 200 })
    expect(dropped).toEqual(['note'])
  })

  test('inherited and undefined keys do nothing', () => {
    expect(redactAttrs({ code: undefined }).attrs).toEqual({})
    expect(redactAttrs(undefined).attrs).toEqual({})
    expect(redactAttrs(Object.create({ code: 'Inherited' })).attrs).toEqual({})
  })
})

test('names are lower-case words', () => {
  expect(validName('first_upload')).toBe(true)
  expect(validName('treesync.flush')).toBe(true)
  expect(validName('Amina Wanjiru')).toBe(false)
  expect(validName('')).toBe(false)
  expect(validName('x'.repeat(49))).toBe(false)
})

test('breadcrumbs hold screen templates and action names only', () => {
  expect(validBreadcrumb({ kind: 'screen', name: '/family/person/:personId' })).toBe(true)
  expect(validBreadcrumb({ kind: 'action', name: 'upload' })).toBe(true)
  expect(validBreadcrumb({ kind: 'screen', name: `/family/person/${ULID}` })).toBe(false)
  expect(validBreadcrumb({ kind: 'action', name: 'Saved Amina' })).toBe(false)
})

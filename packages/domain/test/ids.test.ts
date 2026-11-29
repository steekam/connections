import fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { asId, encodeId, isId, newId, seededIds } from '../src/index'

describe('ids', () => {
  test('newId makes 26-character Crockford base32 ids', () => {
    const id = newId('person')
    expect(id).toHaveLength(26)
    expect(isId(id)).toBe(true)
    expect(newId('person')).not.toBe(id)
  })

  test('encodeId is injective on 16-byte inputs and always valid', () => {
    fc.assert(
      fc.property(
        fc.uint8Array({ minLength: 16, maxLength: 16 }),
        fc.uint8Array({ minLength: 16, maxLength: 16 }),
        (a, b) => {
          expect(isId(encodeId(a))).toBe(true)
          if (a.some((x, i) => x !== b[i])) expect(encodeId(a)).not.toBe(encodeId(b))
        },
      ),
    )
  })

  test('encodeId rejects the wrong length', () => {
    expect(() => encodeId(new Uint8Array(15))).toThrow(RangeError)
  })

  test('asId rejects invalid strings', () => {
    expect(() => asId('person', 'not-an-id')).toThrow(RangeError)
    expect(() => asId('person', 'I0000000000000000000000000')).toThrow(RangeError)
    expect(asId('person', '0000000000000000000000000A')).toBe('0000000000000000000000000A')
  })

  test('seededIds is deterministic', () => {
    const a = seededIds(42)
    const b = seededIds(42)
    expect([a.next('person'), a.next('union')]).toEqual([b.next('person'), b.next('union')])
    expect(seededIds(43).next('person')).not.toBe(seededIds(42).next('person'))
  })
})

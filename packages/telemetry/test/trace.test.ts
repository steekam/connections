import { describe, expect, test } from 'vitest'
import { childOf, formatTraceparent, isTraceId, newTrace, parseTraceparent } from '../src/trace'

const example = '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01'

describe('traceparent', () => {
  test('parses the W3C example', () => {
    expect(parseTraceparent(example)).toEqual({
      traceId: '4bf92f3577b34da6a3ce929d0e0e4736',
      spanId: '00f067aa0ba902b7',
      sampled: true,
    })
  })

  test('formats what it parses, byte for byte', () => {
    expect(formatTraceparent(parseTraceparent(example)!)).toBe(example)
    const unsampled = '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-00'
    expect(formatTraceparent(parseTraceparent(unsampled)!)).toBe(unsampled)
  })

  test('a new trace round-trips and uses random ids', () => {
    const a = newTrace()
    const b = newTrace()
    expect(a.traceId).toMatch(/^[0-9a-f]{32}$/)
    expect(a.spanId).toMatch(/^[0-9a-f]{16}$/)
    expect(a.traceId).not.toBe(b.traceId)
    expect(parseTraceparent(formatTraceparent(a))).toEqual(a)
  })

  test('a child keeps the trace and changes the span', () => {
    const parent = newTrace()
    const child = childOf(parent)
    expect(child.traceId).toBe(parent.traceId)
    expect(child.spanId).not.toBe(parent.spanId)
  })

  test.each([
    ['nothing', undefined],
    ['an empty string', ''],
    ['upper case', example.toUpperCase()],
    ['version ff', example.replace(/^00/, 'ff')],
    ['an all-zero trace id', `00-${'0'.repeat(32)}-00f067aa0ba902b7-01`],
    ['an all-zero span id', `00-4bf92f3577b34da6a3ce929d0e0e4736-${'0'.repeat(16)}-01`],
    ['a short trace id', '00-4bf92f3577b34da6a3ce929d0e0e47-00f067aa0ba902b7-01'],
    ['too few fields', '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7'],
    ['version 00 with extra fields', `${example}-extra`],
  ])('refuses %s', (_, header) => {
    expect(parseTraceparent(header)).toBeUndefined()
  })

  test('accepts a later version with extra fields', () => {
    expect(
      parseTraceparent(`01-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01-extra`),
    ).toMatchObject({ traceId: '4bf92f3577b34da6a3ce929d0e0e4736' })
  })

  test('isTraceId', () => {
    expect(isTraceId('4bf92f3577b34da6a3ce929d0e0e4736')).toBe(true)
    expect(isTraceId('0'.repeat(32))).toBe(false)
    expect(isTraceId('01J9ZK3Q7M8N4P5R6S7T8V9W0X')).toBe(false)
  })
})

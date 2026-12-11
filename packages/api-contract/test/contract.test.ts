import { Result, Schema } from 'effect'
import { HttpApi } from 'effect/http-api'
import { describe, expect, test } from 'vitest'
import {
  Api,
  Bytes,
  DeviceCertificate,
  isPadmeSize,
  KdfMemlimit,
  KdfOpslimit,
  LogEntry,
  MAX_BATCH_EVENTS,
  maxLogEntryBytes,
  padme,
  PasswordLogin,
  RedemptionDecision,
  RotateKey,
  SocialRecoveryConfig,
  TelemetryBatch,
  TelemetryEvent,
  TelemetryItem,
  TreeId,
} from '../src/index'

describe('padme', () => {
  test('matches published values', () => {
    expect([0, 1, 2, 3, 9, 100, 1000, 1023, 1025, 10_000].map(padme)).toEqual([
      0, 1, 2, 3, 10, 104, 1024, 1024, 1088, 10_240,
    ])
  })

  test('is idempotent, never shrinks and adds at most 12%', () => {
    for (let n = 2; n < 200_000; n += 97) {
      const p = padme(n)
      expect(p).toBeGreaterThanOrEqual(n)
      expect(padme(p)).toBe(p)
      expect(isPadmeSize(p)).toBe(true)
      expect((p - n) / n).toBeLessThan(0.12)
    }
  })
})

describe('schemas', () => {
  test('ids are 26-character Crockford base32', () => {
    const decode = Schema.decodeUnknownResult(TreeId)
    expect(Result.isSuccess(decode('01JDZ8Q9X3M4N5P6R7S8T9V0WX'))).toBe(true)
    expect(Result.isFailure(decode('01jdz8q9x3m4n5p6r7s8t9v0wx'))).toBe(true)
    expect(Result.isFailure(decode('01JDZ8Q9X3M4N5P6R7S8T9V0WI'))).toBe(true)
  })

  test('bytes decode from base64url and check their length', () => {
    const decode = Schema.decodeUnknownResult(Bytes(3, 3))
    expect(Result.getOrThrow(decode('AQID'))).toEqual(new Uint8Array([1, 2, 3]))
    expect(Result.isFailure(decode('AQIDBA'))).toBe(true)
  })
})

const endpoints = (): Array<{ method: string; path: string; name: string }> => {
  const found: Array<{ method: string; path: string; name: string }> = []
  HttpApi.reflect(Api, {
    onGroup: () => {},
    onEndpoint: ({ endpoint }) => {
      found.push({ method: endpoint.method, path: endpoint.path, name: endpoint.name })
    },
  })
  return found
}

test('every endpoint path lives under /api', () => {
  const paths = endpoints().map((endpoint) => endpoint.path)
  expect(paths.length).toBeGreaterThan(30)
  for (const path of paths) expect(path.startsWith('/api/')).toBe(true)
})

describe('accounts and sign-in', () => {
  const accepts = (schema: Schema.Codec<unknown, unknown>, value: unknown) =>
    Result.isSuccess(Schema.decodeUnknownResult(schema)(value))
  const b64 = (length: number) => 'A'.repeat(Math.ceil((length * 4) / 3))

  test('there is no public key directory', () => {
    const names = endpoints().map((endpoint) => `${endpoint.method} ${endpoint.path}`)
    expect(names.filter((name) => name.includes('/keys'))).toEqual([])
    expect(endpoints().map((endpoint) => endpoint.name)).not.toContain('publicKeys')
  })

  test('a device certificate is longer than a bare signature', () => {
    expect(accepts(DeviceCertificate, b64(162))).toBe(true)
    expect(accepts(DeviceCertificate, b64(63))).toBe(false)
    expect(accepts(DeviceCertificate, b64(257))).toBe(false)
  })

  test('passwords register with exact parameters and send authKey, never a verifier', () => {
    const valid = {
      login: 'wanjiru@example.com',
      kdfSalt: b64(16),
      kdfOpslimit: 3,
      kdfMemlimit: 64 * 1024 * 1024,
      authKey: b64(32),
      wrappedUmk: b64(72),
    }
    expect(accepts(PasswordLogin, valid)).toBe(true)
    expect(accepts(PasswordLogin, { ...valid, kdfSalt: b64(32) })).toBe(false)
    expect(accepts(PasswordLogin, { ...valid, authKey: b64(31) })).toBe(false)
    expect(Object.keys(PasswordLogin.fields)).not.toContain('authVerifier')
    for (const bad of [2, 17, 3.5]) expect(accepts(KdfOpslimit, bad)).toBe(false)
    for (const bad of [64 * 1024 * 1024 - 1024, 513 * 1024 * 1024, 64 * 1024 * 1024 + 1]) {
      expect(accepts(KdfMemlimit, bad)).toBe(false)
    }
  })

  test('trusted-relative recovery takes 3 to 5 people and a threshold of 2 to their number', () => {
    const share = { trusteeId: '01JDZ8Q9X3M4N5P6R7S8T9V0WX', sealedShare: b64(200) }
    const proof = { method: 'password', authKey: b64(32) }
    const valid = {
      setId: 'A'.repeat(22),
      generation: 1,
      threshold: 2,
      delaySeconds: 24 * 60 * 60,
      wrappedUmk: b64(72),
      shares: [share, ...['B', 'C'].map((c) => ({ ...share, trusteeId: c.repeat(26) }))],
      proof,
    }
    expect(accepts(SocialRecoveryConfig, valid)).toBe(true)
    expect(accepts(SocialRecoveryConfig, { ...valid, threshold: 1 })).toBe(false)
    expect(accepts(SocialRecoveryConfig, { ...valid, threshold: 5 })).toBe(true)
    expect(accepts(SocialRecoveryConfig, { ...valid, shares: valid.shares.slice(1) })).toBe(false)
    // The same trustee more than once.
    expect(accepts(SocialRecoveryConfig, { ...valid, shares: [share, share, share] })).toBe(false)
    expect(accepts(SocialRecoveryConfig, { ...valid, generation: 0 })).toBe(false)
    expect(accepts(SocialRecoveryConfig, { ...valid, delaySeconds: -1 })).toBe(false)
    expect(accepts(SocialRecoveryConfig, { ...valid, proof: undefined })).toBe(false)
  })

  test('trusted-relative recovery is routed, and collecting needs the proof', () => {
    const paths = endpoints().map((endpoint) => `${endpoint.method} ${endpoint.path}`)
    expect(paths).toContain('POST /api/recovery/kit')
    expect(paths).toContain('PUT /api/recovery/social')
    expect(paths).toContain('POST /api/recovery/requests/:requestId/collect')
    expect(paths).toContain('POST /api/helper-invites/:inviteId/open')
  })

  test('a rotation and an approval carry their log entries and wraps', () => {
    const wrap = {
      recipientKind: 'account',
      recipientId: 'a',
      scope: 'details',
      wrappedKey: b64(80),
    }
    const rotation = {
      seenSeq: 3,
      dropped: [],
      logEntries: [b64(300), b64(300)],
      keyWraps: [wrap],
      sealedKeyrings: { main: b64(100), details: b64(100) },
    }
    expect(accepts(RotateKey, rotation)).toBe(true)
    expect(accepts(RotateKey, { ...rotation, logEntries: [] })).toBe(false)
    expect(accepts(RotateKey, { ...rotation, keyWraps: [{ ...wrap, scope: 'all' }] })).toBe(false)
    expect(accepts(RedemptionDecision, { decision: 'declined' })).toBe(true)
    expect(accepts(RedemptionDecision, { decision: 'approved' })).toBe(false)
    const approved = { decision: 'approved', logEntry: b64(300), keyWraps: [wrap] }
    expect(accepts(RedemptionDecision, approved)).toBe(true)
  })
})

// Crypto review 2, F7 and F11.
describe('rotations', () => {
  const accepts = (schema: Schema.Codec<unknown, unknown>, value: unknown) =>
    Result.isSuccess(Schema.decodeUnknownResult(schema)(value))
  // Zero bytes in base64url.
  const bytes = (length: number) => 'A'.repeat(Math.ceil((length * 4) / 3))

  test('a log entry has room for 4096 cutoffs', () => {
    expect(maxLogEntryBytes).toBeGreaterThan(4096 * 73 + 1024)
    expect(accepts(LogEntry, bytes(maxLogEntryBytes))).toBe(true)
    expect(accepts(LogEntry, bytes(maxLogEntryBytes + 1))).toBe(false)
  })

  test('the request carries the last sequence number the owner saw', () => {
    const body = {
      dropped: [],
      logEntries: [bytes(maxLogEntryBytes)],
      keyWraps: [],
      sealedKeyrings: { main: 'AA', details: 'AA' },
    }
    expect(accepts(RotateKey, { ...body, seenSeq: 4 })).toBe(true)
    expect(accepts(RotateKey, body)).toBe(false)
  })

  // Crypto review 3, H1.
  test('and names the streams it leaves behind', () => {
    const body = {
      seenSeq: 4,
      logEntries: [bytes(200)],
      keyWraps: [],
      sealedKeyrings: { main: 'AA', details: 'AA' },
    }
    const stream = { devicePk: bytes(32), kind: 'inbox' }
    expect(accepts(RotateKey, { ...body, dropped: [stream] })).toBe(true)
    expect(accepts(RotateKey, body)).toBe(false)
    expect(accepts(RotateKey, { ...body, dropped: [{ ...stream, kind: 'vault' }] })).toBe(false)
  })
})

describe('telemetry batch', () => {
  const traceparent = '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01'
  const screen = { event: 'screen', appVersion: '0.1.0', screen: '/me' }
  const accepts = (schema: Schema.Codec<unknown, unknown>, value: unknown) =>
    Result.isSuccess(Schema.decodeUnknownResult(schema)(value, { onExcessProperty: 'error' }))

  test('an item is an event with a trace, and a single event has none', () => {
    expect(accepts(TelemetryItem, { ...screen, traceparent })).toBe(true)
    expect(accepts(TelemetryItem, screen)).toBe(false)
    expect(accepts(TelemetryEvent, screen)).toBe(true)
    expect(accepts(TelemetryEvent, { ...screen, traceparent })).toBe(false)
    expect(accepts(TelemetryItem, { ...screen, traceparent: 'abc' })).toBe(false)
    expect(accepts(TelemetryItem, { ...screen, traceparent, accountId: 'x' })).toBe(false)
  })

  test('a batch holds one to ten items, each checked later on its own', () => {
    const batch = (n: number) => ({ events: Array.from({ length: n }, () => ({ anything: 1 })) })
    expect(accepts(TelemetryBatch, batch(0))).toBe(false)
    expect(accepts(TelemetryBatch, batch(1))).toBe(true)
    expect(accepts(TelemetryBatch, batch(MAX_BATCH_EVENTS))).toBe(true)
    expect(accepts(TelemetryBatch, batch(MAX_BATCH_EVENTS + 1))).toBe(false)
  })
})

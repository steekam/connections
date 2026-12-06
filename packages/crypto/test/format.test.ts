// Encodings, constants and the package surface.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { Reader, Writer, fromBase32, fromBase64Url, toBase32, toBase64Url } from '../src/codec'
import { Format, KdfContext } from '../src/formats'
import * as api from '../src/index'
import { signingMessage } from '../src/wire'
import { WORDLIST } from '../src/wordlist'
import { bytes, errorCode } from './helpers'

describe('encodings', () => {
  // RFC 4648 §10, without padding.
  test.each([
    ['', '', ''],
    ['f', 'MY', 'Zg'],
    ['fo', 'MZXQ', 'Zm8'],
    ['foo', 'MZXW6', 'Zm9v'],
    ['foob', 'MZXW6YQ', 'Zm9vYg'],
    ['fooba', 'MZXW6YTB', 'Zm9vYmE'],
    ['foobar', 'MZXW6YTBOI', 'Zm9vYmFy'],
  ])('RFC 4648 vector %j', (text, base32, base64) => {
    expect(toBase32(bytes(text))).toBe(base32)
    expect(toBase64Url(bytes(text))).toBe(base64)
    expect(fromBase32(base32)).toEqual(bytes(text))
    expect(fromBase64Url(base64)).toEqual(bytes(text))
  })

  test('round trips', () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 200 }), (data) => {
        expect(fromBase32(toBase32(data))).toEqual(data)
        expect(fromBase64Url(toBase64Url(data))).toEqual(data)
        expect(toBase64Url(data)).toBe(Buffer.from(data).toString('base64url'))
      }),
    )
  })

  test('only canonical text is accepted', () => {
    for (const bad of ['MZ', 'M', 'my', 'M=', 'MZXW6YTBA']) {
      expect(errorCode(() => fromBase32(bad))).toBe('malformed')
    }
    for (const bad of ['Zh', 'Z', 'Zg==', 'Zm9+']) {
      expect(errorCode(() => fromBase64Url(bad))).toBe('malformed')
    }
  })

  test('integers and strings are big-endian and length-prefixed', () => {
    const out = new Writer().u8(1).u16(0x0203).u32(0x04050607).u64(8).str('é').finish()
    expect(Buffer.from(out).toString('hex')).toBe(
      '01020304050607' + '0000000000000008' + '0002c3a9',
    )
    const reader = new Reader(out)
    expect([reader.u8(), reader.u16(), reader.u32(), reader.u64(), reader.str()]).toEqual([
      1,
      0x0203,
      0x04050607,
      8,
      'é',
    ])
    reader.end()
    expect(errorCode(() => new Reader(Uint8Array.of(0, 1, 0xff)).str())).toBe('malformed')
  })

  test('the reader copies, even from a Node Buffer', () => {
    const source = Buffer.from([1, 2, 3])
    new Reader(source).fixed(3).fill(0)
    expect([...source]).toEqual([1, 2, 3])
  })
})

describe('constants', () => {
  test('KDF contexts are 8 ASCII bytes and unique', () => {
    const contexts = Object.values(KdfContext)
    for (const context of contexts) expect(context).toMatch(/^[a-z_]{8}$/)
    expect(new Set(contexts).size).toBe(contexts.length)
  })

  test('format ids are unique', () => {
    const ids = Object.values(Format)
    expect(new Set(ids).size).toBe(ids.length)
  })

  test('the word list is the BIP39 English list', () => {
    expect(WORDLIST).toHaveLength(2048)
    expect(new Set(WORDLIST.map((word) => word.slice(0, 4))).size).toBe(2048)
    expect(
      createHash('sha256')
        .update(`${WORDLIST.join('\n')}\n`)
        .digest('hex'),
    ).toBe('2f5eed53a4727b4bf8880d8f3f199efc90e58503646d9ff8eff3a2ed3b24dbda')
  })
})

describe('signatures', () => {
  test('a server can rebuild the bytes of a general signature', async () => {
    await api.init()
    const device = api.generateDeviceKey()
    const message = bytes('member added')
    const signature = api.sign(device, 'review', message)
    const key = await crypto.subtle.importKey('raw', device.publicKey.slice(), 'Ed25519', false, [
      'verify',
    ])
    const signed = signingMessage('review', message).slice()
    expect(await crypto.subtle.verify('Ed25519', key, signature.slice(), signed)).toBe(true)
  })
})

describe('package surface', () => {
  // A new export is a deliberate change: update this list and check that it leaks no secret.
  test('runtime exports', () => {
    expect(Object.keys(api).sort()).toMatchSnapshot()
  })

  test('the server-safe wire entry point imports no libsodium and no secrets', () => {
    const seen = new Set<string>()
    const external: string[] = []
    const visit = (name: string) => {
      if (seen.has(name)) return
      seen.add(name)
      const source = readFileSync(join(import.meta.dirname, '../src', `${name}.ts`), 'utf8')
      for (const [, specifier] of source.matchAll(/(?:from|import\()\s*'([^']+)'/g)) {
        if (specifier!.startsWith('./')) visit(specifier!.slice(2))
        else external.push(specifier!)
      }
    }
    visit('wire')
    expect(external).toEqual([])
    expect([...seen].sort()).toEqual([
      'codec',
      'errors',
      'formats',
      'log-state',
      'log-wire',
      'recovery-approval',
      'server-rules',
      'wire',
    ])
  })
})

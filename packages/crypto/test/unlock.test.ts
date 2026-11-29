import { beforeAll, describe, expect, test } from 'vitest'
import { reveal } from '../src/handles'
import { init, loadSumo } from '../src/sodium'
import { generateUserMasterKey, unwrapUserMasterKey, wrapUserMasterKey } from '../src/umk'
import {
  MIN_MEMLIMIT,
  MIN_OPSLIMIT,
  createPasswordParams,
  derivePasskeyUnlock,
  derivePasswordUnlock,
  passkeyPrfSalt,
} from '../src/unlock'
import { asyncErrorCode, bytes, errorCode, hex, unhex } from './helpers'

beforeAll(init)

describe('password', () => {
  test('splits one 64-byte Argon2id output into the unlock key and the auth key', async () => {
    const sumo = await loadSumo()
    const params = createPasswordParams()
    const direct = sumo.crypto_pwhash(
      64,
      bytes('password'),
      params.salt,
      MIN_OPSLIMIT,
      MIN_MEMLIMIT,
      sumo.crypto_pwhash_ALG_ARGON2ID13,
    )
    const { unlockKey, authKey } = await derivePasswordUnlock('password', params)
    expect(hex(reveal(unlockKey))).toBe(hex(direct.slice(0, 32)))
    expect(hex(authKey)).toBe(hex(direct.slice(32)))
  })

  test('same password and parameters unlock; others do not', async () => {
    const umk = generateUserMasterKey()
    const params = createPasswordParams()
    const first = await derivePasswordUnlock('correct horse', params)
    const wrapped = wrapUserMasterKey(first.unlockKey, umk, 'account-1')
    const again = await derivePasswordUnlock('correct horse', params)
    expect(reveal(unwrapUserMasterKey(again.unlockKey, wrapped, 'account-1'))).toEqual(reveal(umk))
    const wrong = await derivePasswordUnlock('correct horsf', params)
    expect(errorCode(() => unwrapUserMasterKey(wrong.unlockKey, wrapped, 'account-1'))).toBe(
      'decrypt-failed',
    )
    const otherSalt = await derivePasswordUnlock('correct horse', createPasswordParams())
    expect(otherSalt.authKey).not.toEqual(first.authKey)
    expect(first.authKey).not.toEqual(reveal(first.unlockKey))
  })

  test('composed and decomposed accents are the same password', async () => {
    const params = createPasswordParams()
    const composed = await derivePasswordUnlock('café', params)
    const decomposed = await derivePasswordUnlock('café', params)
    expect(decomposed.authKey).toEqual(composed.authKey)
  })

  test('refuses weak, excessive or malformed parameters', async () => {
    const params = createPasswordParams()
    const code = (override: object) =>
      asyncErrorCode(() => derivePasswordUnlock('pw', { ...params, ...override }))
    expect(await code({ opslimit: MIN_OPSLIMIT - 1 })).toBe('weak-parameters')
    expect(await code({ memlimit: MIN_MEMLIMIT - 1024 })).toBe('weak-parameters')
    expect(await code({ opslimit: 1000 })).toBe('invalid-argument')
    expect(await code({ memlimit: 2 ** 31 })).toBe('invalid-argument')
    expect(await code({ salt: new Uint8Array(8) })).toBe('invalid-argument')
    expect(await asyncErrorCode(() => derivePasswordUnlock('', params))).toBe('invalid-argument')
  })
})

describe('passkey PRF', () => {
  test('is a fixed function of the PRF output', () => {
    const output = unhex('ab'.repeat(32))
    const umk = generateUserMasterKey()
    const wrapped = wrapUserMasterKey(derivePasskeyUnlock(output), umk, 'account-1')
    expect(reveal(unwrapUserMasterKey(derivePasskeyUnlock(output), wrapped, 'account-1'))).toEqual(
      reveal(umk),
    )
    const other = derivePasskeyUnlock(unhex('ac'.repeat(32)))
    expect(errorCode(() => unwrapUserMasterKey(other, wrapped, 'account-1'))).toBe('decrypt-failed')
    expect(reveal(derivePasskeyUnlock(output))).not.toEqual(output)
  })

  test('rejects output of the wrong length', () => {
    expect(errorCode(() => derivePasskeyUnlock(new Uint8Array(31)))).toBe('invalid-argument')
    expect(passkeyPrfSalt()).toHaveLength(32)
    expect(passkeyPrfSalt()).toEqual(passkeyPrfSalt())
  })
})

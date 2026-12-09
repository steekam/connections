import { beforeAll, describe, expect, test } from 'vitest'
import { openFormLinkRecord, sealFormLinkRecord } from '../src/form-record'
import { setRandomSourceForTesting } from '../src/random'
import { init } from '../src/sodium'
import { deriveVaultKey, umkFromBytes } from '../src/umk'
import { errorCode, expectEveryBitFlipRejected } from './helpers'

beforeAll(init)

const vaultKeyOf = (fill: number, accountId = 'account-1') =>
  deriveVaultKey(umkFromBytes(new Uint8Array(32).fill(fill)), accountId)

// 32 bytes of 0x07, as base64url.
const record = {
  secret: 'BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc',
  treeId: 'tree-1',
  anchorId: 'person-1',
}

// FORMATS.md, "Form link record".
const example =
  '150100096163636f756e742d3100066c696e6b2d3124242424242424242424242424242424242424242424' +
  '242479d5d4cfd28d7d3e7897acf330c26e070c3848eda40b9aa0d1fb9b1150819292da9115e72bcf' +
  '4ebf01af5b9463cdfc9ed1434c1259e510fa446ba27dfb6449dbb4b4'

const unhex = (text: string) => new Uint8Array(Buffer.from(text, 'hex'))

describe('the record of a form link, kept for the keeper’s other phones', () => {
  test('the worked example in FORMATS.md seals and opens', () => {
    setRandomSourceForTesting((length) => new Uint8Array(length).fill(0x24))
    try {
      const sealed = sealFormLinkRecord(vaultKeyOf(1), 'link-1', record)
      expect(Buffer.from(sealed).toString('hex')).toBe(example)
    } finally {
      setRandomSourceForTesting(undefined)
    }
    expect(openFormLinkRecord(vaultKeyOf(1), 'link-1', unhex(example))).toEqual(record)
  })

  test('only the same account’s vault key opens it', () => {
    const sealed = sealFormLinkRecord(vaultKeyOf(1), 'link-1', record)
    expect(errorCode(() => openFormLinkRecord(vaultKeyOf(2), 'link-1', sealed))).toBe(
      'decrypt-failed',
    )
    expect(errorCode(() => openFormLinkRecord(vaultKeyOf(1, 'account-2'), 'link-1', sealed))).toBe(
      'wrong-context',
    )
  })

  test('the server cannot show one link’s record under another link', () => {
    const sealed = sealFormLinkRecord(vaultKeyOf(1), 'link-1', record)
    expect(errorCode(() => openFormLinkRecord(vaultKeyOf(1), 'link-2', sealed))).toBe(
      'wrong-context',
    )
  })

  test('a changed record is refused', () => {
    const sealed = sealFormLinkRecord(vaultKeyOf(1), 'link-1', record)
    expectEveryBitFlipRejected(sealed, (tampered) =>
      openFormLinkRecord(vaultKeyOf(1), 'link-1', tampered),
    )
  })
})

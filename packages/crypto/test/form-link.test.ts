import { createHash } from 'node:crypto'
import { beforeAll, describe, expect, test } from 'vitest'
import { createFormLink, openFormAnswer, parseFormLink, sealFormAnswer } from '../src/form-link'
import { init } from '../src/sodium'
import { errorCode, expectEveryBitFlipRejected } from './helpers'

beforeAll(init)

describe('form links', () => {
  test('the link tells the relative the first name, and nothing else is needed to answer', async () => {
    const created = await createFormLink('Wanjirũ')
    const link = parseFormLink(`#${created.fragment}`)
    expect(link.firstName).toBe('Wanjirũ')
    // The server is given only the hash of what the relative's browser will present.
    expect(Buffer.from(created.tokenHash).toString('hex')).toBe(
      createHash('sha256').update(link.token).digest('hex'),
    )
  })

  test('an answer opens with its own link’s key and not with another link’s', async () => {
    const mine = await createFormLink('Wanjiru')
    const other = await createFormLink('Wanjiru')
    const sealed = sealFormAnswer(parseFormLink(mine.fragment), { from: 'Njeri Kamau' })

    expect(openFormAnswer(mine.secret, sealed)).toEqual({ from: 'Njeri Kamau' })
    expect(errorCode(() => openFormAnswer(other.secret, sealed))).toBe('decrypt-failed')
  })

  test('a changed answer is refused', async () => {
    const { fragment, secret } = await createFormLink('Wanjiru')
    const sealed = sealFormAnswer(parseFormLink(fragment), { from: 'Njeri' })
    expectEveryBitFlipRejected(sealed, (tampered) => openFormAnswer(secret, tampered))
  })

  test('the length of the name does not show in the size of the answer', async () => {
    const link = parseFormLink((await createFormLink('Wanjiru')).fragment)
    expect(sealFormAnswer(link, { from: 'Jo' })).toHaveLength(560)
    expect(sealFormAnswer(link, { from: 'Josephine Wanjiru Kamau' })).toHaveLength(560)
  })

  test('a cut-off or foreign link is refused', async () => {
    const { fragment } = await createFormLink('Wanjiru')
    const [version, token, publicKey] = fragment.split('.')
    expect(errorCode(() => parseFormLink(`${version}.${token}.${publicKey}`))).toBe('malformed')
    expect(errorCode(() => parseFormLink(`9.${token}.${publicKey}.`))).toBe('unsupported-format')
    expect(errorCode(() => parseFormLink(''))).toBe('malformed')
  })
})

import { createHash } from 'node:crypto'
import { beforeAll, describe, expect, test } from 'vitest'
import {
  createFormLink,
  formSuggestionId,
  openFormAnswer,
  openFormPhoto,
  parseFormLink,
  sealFormAnswer,
  sealFormPhoto,
} from '../src/form-link'
import { Writer } from '../src/codec'
import { padToBucket, padmeLength } from '../src/padding'
import { seal } from '../src/primitives'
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

  test('an answer describing a family arrives as it was sent', async () => {
    const { fragment, secret } = await createFormLink('Joseph')
    const answer = {
      from: 'Njeri Kamau',
      people: [{ key: 'p1', name: 'Wanjirũ', sex: 'female' }],
      unions: [{ partners: ['anchor', 'p1'], rank: 1 }],
    }
    expect(openFormAnswer(secret, sealFormAnswer(parseFormLink(fragment), answer))).toEqual(answer)
  })

  test('an answer sent before families could be described still opens', async () => {
    const { fragment, secret } = await createFormLink('Wanjiru')
    // Version 1: `14 01 | from str`.
    const old = new Writer().u8(0x14).u8(1).str('Njeri Kamau').finish()
    const sealed = seal(padToBucket(old), parseFormLink(fragment).publicKey)
    expect(openFormAnswer(secret, sealed)).toEqual({ from: 'Njeri Kamau' })
  })

  test('a changed answer is refused', async () => {
    const { fragment, secret } = await createFormLink('Wanjiru')
    const sealed = sealFormAnswer(parseFormLink(fragment), { from: 'Njeri' })
    expectEveryBitFlipRejected(sealed, (tampered) => openFormAnswer(secret, tampered))
  })

  test('an answer gets the same suggestion id every time it is collected, and only it does', async () => {
    const mine = await createFormLink('Wanjiru')
    const other = await createFormLink('Wanjiru')
    const first = formSuggestionId(mine.secret, 'answer-1')

    expect(first).toHaveLength(16)
    expect(formSuggestionId(mine.secret, 'answer-1')).toEqual(first)
    expect(formSuggestionId(mine.secret, 'answer-2')).not.toEqual(first)
    expect(formSuggestionId(other.secret, 'answer-1')).not.toEqual(first)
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

describe('photos sent with an answer', () => {
  const picture = new Uint8Array(1000).map((_, index) => index % 256)

  test('open with their own link’s key and not with another link’s', async () => {
    const mine = await createFormLink('Wanjiru')
    const other = await createFormLink('Wanjiru')
    const { sealed, hash } = sealFormPhoto(parseFormLink(mine.fragment), picture)

    expect(sealed).toHaveLength(padmeLength(sealed.length))
    expect(openFormPhoto(mine.secret, sealed, hash)).toEqual(picture)
    expect(errorCode(() => openFormPhoto(other.secret, sealed, hash))).toBe('decrypt-failed')
  })

  test('another photo sealed to the same link is refused in its place', async () => {
    const { fragment, secret } = await createFormLink('Wanjiru')
    const link = parseFormLink(fragment)
    const { hash } = sealFormPhoto(link, picture)
    const swapped = sealFormPhoto(link, picture).sealed
    expect(errorCode(() => openFormPhoto(secret, swapped, hash))).toBe('wrong-context')
  })

  test('the largest photo fits in what the server takes', async () => {
    const link = parseFormLink((await createFormLink('Wanjiru')).fragment)
    const { sealed } = sealFormPhoto(link, new Uint8Array(110_000))
    expect(sealed.length).toBeLessThanOrEqual(150 * 1024)
  })
})

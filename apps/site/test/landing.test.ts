/** The rows marked [test] in docs/design/site-rubrics.md that belong to the landing page. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, inject, test } from 'vitest'
import { questions } from '../src/lib/questions'

const text = (html: string) =>
  html
    .replace(/<(script|head)[\s>][\s\S]*?<\/\1>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()

const page = readFileSync(join(inject('built'), 'index.html'), 'utf8')
const words = text(page)

test('the headline is the tagline, which appears at most once more', () => {
  expect(page).toMatch(/<h1[^>]*>Know your people\.<\/h1>/)
  expect(words.match(/know your people/gi)!.length).toBeLessThanOrEqual(2)
})

test('the copy has no slogans, no judgement of families and no internal words', () => {
  for (const banned of [
    /not even (us|the)/i,
    /every child in/i,
    /\breal famil/i,
    /\bbroken\b/i,
    /\bcomplicated\b/i,
    /every kind of/i,
    /\bkeepers?\b/i,
    /\bthe record\b/i,
    /\bciphertext\b/i,
    /\bsync/i,
    /\bnodes?\b/i,
    /family unit/i,
    /any change can/i,
    /\bbook\b/i,
  ])
    expect(words).not.toMatch(banned)
  // Two sentences of three words or fewer in a row read as a slogan.
  const blocks = [...page.matchAll(/<(p|h2|h3|li|summary|figcaption)\b[^>]*>([\s\S]*?)<\/\1>/g)]
  expect(blocks.length).toBeGreaterThan(20)
  for (const [, , html = ''] of blocks) {
    const short = text(html)
      .split(/(?<=[.!?])\s+/)
      .map((sentence) => sentence.split(' ').length <= 3)
    expect(
      short.some((is, i) => is && short[i + 1]),
      text(html),
    ).toBe(false)
  }
})

test('“end-to-end encrypted” appears once, in the questions', () => {
  expect(words.match(/end-to-end encrypted/gi)).toHaveLength(1)
  expect(questions.some(({ answer }) => answer.includes('end-to-end encrypted'))).toBe(true)
})

test('the page says once, by the first picture, that the family is invented', () => {
  expect(words.match(/invented/gi)).toHaveLength(1)
  expect(page.indexOf('is invented')).toBeLessThan(page.indexOf('<h2'))
})

test('every picture has alt text and a size', () => {
  const pictures = page.match(/<img [^>]*>/g)!
  expect(pictures.length).toBeGreaterThanOrEqual(6)
  for (const picture of pictures) {
    expect(picture).toMatch(/ alt="[^"]{20,}"/)
    expect(picture).toMatch(/ width="\d+"/)
    expect(picture).toMatch(/ height="\d+"/)
  }
})

test('the title and description say it is a family tree', () => {
  expect(/<title>([^<]*)/.exec(page)?.[1]).toContain('family tree')
  expect(/<meta name="description" content="([^"]*)/.exec(page)?.[1]).toContain('family tree')
})

test('the FAQ data holds the questions and answers the page shows', () => {
  const data = [...page.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(
    (match) => JSON.parse(match[1]!),
  )
  const faq = data.find((each) => each['@type'] === 'FAQPage')
  const shown = [...page.matchAll(/<summary>([\s\S]*?)<\/summary>\s*<p>([\s\S]*?)<\/p>/g)].map(
    ([, ask = '', answer = '']) => [text(ask), text(answer)],
  )
  expect(shown.length).toBeGreaterThanOrEqual(6)
  expect(
    faq.mainEntity.map((each: { name: string; acceptedAnswer: { text: string } }) => [
      each.name,
      each.acceptedAnswer.text,
    ]),
  ).toEqual(shown)
})

test('nothing on the page needs the security policy loosened', () => {
  expect(page).not.toMatch(/<style|\sstyle=/)
  expect(page.match(/<script(?! type="application\/ld\+json")/g)).toBeNull()
})

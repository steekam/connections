import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'

const page = readFileSync(
  fileURLToPath(new URL('../src/pages/index.astro', import.meta.url)),
  'utf8',
)
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

test('the hero says the tagline', () => {
  expect(page).toMatch(/<h1 id="tagline">Know your people\.<\/h1>/)
})

test('the sections follow the three promises, then the proof', () => {
  const headings = [...page.matchAll(/<h2 id="([\w-]+)">([^<]+)<\/h2>/g)].map((m) => m[1])
  expect(headings).toEqual([
    'privacy-title',
    'easy-title',
    'how-title',
    'couple-title',
    'houses-title',
    'faq-title',
  ])
})

test('the easy section shows bigger writing, simple mode and undo', () => {
  const easy = page.slice(page.indexOf('id="easy-title"'), page.indexOf('id="how-title"'))
  expect([...easy.matchAll(/<h3>([^<]+)<\/h3>/g)].map((m) => m[1])).toEqual([
    'Bigger writing',
    'Simple mode',
    'Undo',
  ])
})

test('the page makes no claim about printing a book', () => {
  expect(text(page)).not.toMatch(/\b(book|print)/i)
})

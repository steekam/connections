import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'
import { inlineHtml, loadGuides, parseGuide } from '../src/lib/guides'

const guides = loadGuides(fileURLToPath(new URL('../src/guides', import.meta.url)))
const pictures = fileURLToPath(new URL('../src/assets/help/', import.meta.url))

test('there are fifteen guides in order', () => {
  expect(guides).toHaveLength(15)
  expect(guides.map((guide) => guide.order)).toEqual([
    1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15,
  ])
  expect(new Set(guides.map((guide) => guide.slug)).size).toBe(15)
})

test.each(guides.map((guide) => [guide.slug, guide] as const))(
  '%s has a title, a summary and steps with expected results',
  (_slug, guide) => {
    expect(guide.title).not.toBe('')
    expect(guide.summary).not.toBe('')
    expect(guide.steps.length).toBeGreaterThan(0)
    for (const step of guide.steps) {
      expect(step.action).not.toBe('')
      expect(step.see).not.toBe('')
    }
  },
)

test('every referenced screenshot exists in src/assets/help', () => {
  for (const guide of guides)
    for (const step of guide.steps)
      if (step.image) {
        expect(step.image.alt).not.toBe('')
        expect(existsSync(pictures + step.image.file), step.image.file).toBe(true)
      }
})

test('every guide says what is not built yet', () => {
  for (const guide of guides) expect(guide.limits.length, guide.slug).toBeGreaterThan(0)
})

test('parseGuide reads steps, images and limits', () => {
  const guide = parseGuide(
    'x',
    '---\ntitle: T\nsummary: S\norder: 3\n---\nIntro.\n\n## Steps\n\n1. Tap **Go**.\n   - See: Done.\n   - Image: a.png | A picture\n\n## Not built yet\n\n- Later.\n',
  )
  expect(guide).toMatchObject({ title: 'T', order: 3, limits: ['Later.'] })
  expect(guide.steps[0]).toEqual({
    action: 'Tap **Go**.',
    see: 'Done.',
    image: { file: 'a.png', alt: 'A picture' },
  })
})

test('inlineHtml escapes markup and keeps bold', () => {
  expect(inlineHtml('<b>**Go**</b>')).toBe('&lt;b&gt;<strong>Go</strong>&lt;/b&gt;')
})

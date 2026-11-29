import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { render } from '@solidjs/web'
import { afterEach, describe, expect, it } from 'vitest'
import * as illustrations from '../src'
import type { IllustrationProps } from '../src'

const { Illustration, ...components } = illustrations
const figures = Object.entries(components)

const BUDGET = 25 * 1024
const svgDir = join(import.meta.dirname, '../src/svg')

let dispose: (() => void) | undefined

function mount(view: () => ReturnType<typeof Illustration>) {
  const host = document.createElement('div')
  document.body.append(host)
  dispose = render(view, host)
  return host.querySelector('svg')!
}

afterEach(() => {
  dispose?.()
  document.body.replaceChildren()
})

describe('components', () => {
  it('exports the twelve figures of the set', () => {
    expect(figures).toHaveLength(12)
  })

  it.each(figures)('%s renders a decorative drawing', (_, Figure) => {
    const svg = mount(() => <Figure />)
    expect(svg.querySelectorAll('path').length).toBeGreaterThan(20)
    expect(svg.querySelector('path')!.namespaceURI).toBe('http://www.w3.org/2000/svg')
    expect(svg.getAttribute('aria-hidden')).toBe('true')
    expect(svg.getAttribute('role')).toBeNull()
    expect(svg.getAttribute('width')).toBe('320')
    expect(svg.getAttribute('data-motion')).toBe('once')
    expect(svg.getAttribute('data-theme')).toBeNull()
  })

  it.each(figures)('%s takes a title, size, theme and motion', (_, Figure) => {
    const props: IllustrationProps = {
      title: 'A picture',
      size: 200,
      theme: 'dark',
      motion: 'off',
      framed: true,
      class: 'hero',
    }
    const svg = mount(() => <Figure {...props} />)
    expect(svg.getAttribute('role')).toBe('img')
    expect(svg.getAttribute('aria-label')).toBe('A picture')
    expect(svg.getAttribute('aria-hidden')).toBeNull()
    expect(svg.getAttribute('width')).toBe('200')
    expect(svg.getAttribute('data-theme')).toBe('dark')
    expect(svg.getAttribute('data-motion')).toBe('off')
    expect(svg.getAttribute('class')).toBe('tw-il tw-il--framed hero')
  })

  it('switches the sorter and the same-person pieces by state', () => {
    const { SyncSorter, SamePerson } = illustrations
    const svg = mount(() => <SyncSorter state="offline" />)
    expect(svg.getAttribute('data-state')).toBe('offline')
    dispose!()
    expect(mount(() => <SamePerson />).getAttribute('data-state')).toBe('approved')
  })
})

describe('SVG files', () => {
  const files = readdirSync(svgDir)

  it('has one file per figure plus one per extra state', () => {
    expect(files).toHaveLength(14)
  })

  it.each(files)('%s is vector only and within budget', (file) => {
    const source = readFileSync(join(svgDir, file))
    expect(gzipSync(source).length).toBeLessThan(BUDGET)
    const doc = new DOMParser().parseFromString(source.toString(), 'image/svg+xml')
    expect(doc.querySelector('parsererror')).toBeNull()
    expect(doc.querySelector('image, foreignObject, script')).toBeNull()
  })
})

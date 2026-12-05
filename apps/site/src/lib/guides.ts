import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export type Step = {
  action: string
  see: string
  image?: { file: string; alt: string }
}

export type Guide = {
  slug: string
  title: string
  summary: string
  order: number
  intro: string[]
  steps: Step[]
  limits: string[]
}

const field = (front: string, name: string) =>
  new RegExp(`^${name}:\\s*(.+)$`, 'm').exec(front)?.[1]?.trim() ?? ''

function section(body: string, heading: string): string {
  const match = new RegExp(`^## ${heading}\\s*$`, 'm').exec(body)
  if (!match) return ''
  const rest = body.slice(match.index + match[0].length)
  return rest.split(/^## /m)[0] ?? ''
}

/** Reads one guide source: frontmatter, an intro, `## Steps` and an optional `## Not built yet`. */
export function parseGuide(slug: string, text: string): Guide {
  const parts = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text)
  if (!parts) throw new Error(`${slug}: missing frontmatter`)
  const [, front = '', body = ''] = parts
  const intro = (body.split(/^## /m)[0] ?? '')
    .split(/\n\s*\n/)
    .map((p) => p.trim().replace(/\s*\n\s*/g, ' '))
    .filter(Boolean)
  const steps = section(body, 'Steps')
    .split(/^\d+\.\s+/m)
    .slice(1)
    .map((block): Step => {
      const lines = block.split('\n')
      const action: string[] = []
      let see = ''
      let image: Step['image']
      for (const line of lines) {
        const seeLine = /^\s*[-*]\s+See:\s*(.+)$/.exec(line)
        const imageLine = /^\s*[-*]\s+Image:\s*(\S+)\s*\|\s*(.+)$/.exec(line)
        if (seeLine) see = seeLine[1]?.trim() ?? ''
        else if (imageLine) image = { file: imageLine[1] ?? '', alt: imageLine[2]?.trim() ?? '' }
        else if (line.trim()) action.push(line.trim())
      }
      return { action: action.join(' '), see, ...(image ? { image } : {}) }
    })
  const limits = section(body, 'Not built yet')
    .split('\n')
    .map((line) => /^\s*[-*]\s+(.+)$/.exec(line)?.[1]?.trim())
    .filter((line): line is string => Boolean(line))
  return {
    slug,
    title: field(front, 'title'),
    summary: field(front, 'summary'),
    order: Number(field(front, 'order')),
    intro,
    steps,
    limits,
  }
}

export function loadGuides(dir: string): Guide[] {
  return readdirSync(dir)
    .filter((name) => name.endsWith('.md'))
    .map((name) => parseGuide(name.replace(/\.md$/, ''), readFileSync(join(dir, name), 'utf8')))
    .sort((a, b) => a.order - b.order)
}

const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** Escapes the text, then turns **bold** into <strong>. Nothing else is allowed in a guide. */
export const inlineHtml = (text: string) =>
  escapeHtml(text).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')

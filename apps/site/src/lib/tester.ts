import type { Guide } from './guides.ts'

const imagePath = (file: string) => `../../apps/site/public/help/${file}`
const pad = (n: number) => String(n).padStart(2, '0')

export const testerFileName = (guide: Guide, index: number) => `${pad(index + 1)}-${guide.slug}.md`

const intro = `# Testing Tawi on your own phone

These pages are the same guides families will read on the Tawi Help pages, with a box to tick for each step.
Follow a guide step by step. For each step, check that you **see** what is written, then tick **Pass** or **Fail**.
When a step fails, write down what you saw instead, and send it with **Something's wrong?** in Tawi.

## Before you start

- **Use two separate accounts on two separate phones.** The sharing guide needs a second person with their own phone and their own account. Do not sign in to both phones as the same person.
- **Save the recovery page first.** Do the guide "Create your account and save the recovery page" before anything else, and keep the page. Without it, a lost password cannot be fixed.
- **The first invite must be for a second owner (keeper).** Tawi only lets you invite a second keeper first. Choose someone you trust fully.
- Use an invented family, not your real one, until you are happy with how Tawi behaves.
- Some steps cannot be fully tested yet. Each guide ends with **Not built yet**, which says honestly what is missing.
- Tawi is a family record, not a DNA test or medical advice.

## The guides

`

export function renderIndex(guides: Guide[]): string {
  const rows = guides.map(
    (guide, i) => `${i + 1}. [${guide.title}](${testerFileName(guide, i)}): ${guide.summary}`,
  )
  return `${intro}${rows.join('\n')}\n`
}

export function renderGuide(guide: Guide, index: number, guides: Guide[]): string {
  const out: string[] = [`# ${index + 1}. ${guide.title}`, '', `${guide.summary}`, '']
  for (const paragraph of guide.intro) out.push(paragraph, '')
  out.push('## Steps', '')
  guide.steps.forEach((step, i) => {
    out.push(`### Step ${i + 1}`, '', step.action, '')
    out.push(`**Expected result:** ${step.see}`, '')
    if (step.image) out.push(`![${step.image.alt}](${imagePath(step.image.file)})`, '')
    out.push('- [ ] Pass', '- [ ] Fail. What I saw instead:', '')
  })
  if (guide.limits.length) {
    out.push('## Not built yet', '')
    for (const limit of guide.limits) out.push(`- ${limit}`)
    out.push('')
  }
  const next = guides[index + 1]
  if (next) out.push(`Next: [${next.title}](${testerFileName(next, index + 1)})`, '')
  out.push('Back to [the index](README.md)', '')
  return out.join('\n')
}

/** Turns an address into its route template, so that no id ever leaves the phone. */
import { screenTemplates, type ScreenTemplate } from '@tawi/api-contract/names'

const literals = (template: string) =>
  template.split('/').filter((part) => !part.startsWith(':')).length

// The template with the most fixed parts wins: /family/add/new before /family/person/:personId.
const patterns = screenTemplates
  .filter((template) => template !== 'other')
  .toSorted((a, b) => literals(b) - literals(a))
  .map((template) => [new RegExp(`^${template.replace(/:\w+/g, '[^/]+')}$`), template] as const)

export const screenTemplate = (pathname: string): ScreenTemplate => {
  const path = pathname.length > 1 ? pathname.replace(/\/$/, '') : pathname
  return patterns.find(([pattern]) => pattern.test(path))?.[1] ?? 'other'
}

let current: ScreenTemplate = '/'

/** The screen the person was last on, not counting the feedback form. */
export const lastScreen = (): ScreenTemplate => current

/** Returns the template when the person has arrived at a different screen. */
export const arriveAt = (pathname: string): ScreenTemplate | undefined => {
  const next = screenTemplate(pathname)
  if (next === '/feedback' || next === current) return undefined
  current = next
  return next
}

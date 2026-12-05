import type { BreadcrumbKind } from './names'
import { validBreadcrumb } from './redact'
import type { Breadcrumb } from './types'

export const BREADCRUMB_LIMIT = 10

/** The last ten screen and action names, never values. Anything else is not stored. */
export interface Breadcrumbs {
  add(kind: BreadcrumbKind, name: string): void
  last(): Breadcrumb[]
}

export const createBreadcrumbs = (limit = BREADCRUMB_LIMIT): Breadcrumbs => {
  const trail: Breadcrumb[] = []
  return {
    add(kind, name) {
      const crumb: Breadcrumb = { kind, name }
      if (!validBreadcrumb(crumb)) return
      trail.push(crumb)
      if (trail.length > limit) trail.shift()
    },
    last: () => [...trail],
  }
}

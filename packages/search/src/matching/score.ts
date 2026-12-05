import type { LinkClasses } from '@tawi/domain'
import type { Profile, Relative, Span } from './profile'
import type { FeatureName, MatchFeature } from './types'
import { bestPair, sharesKey, shownPair, type Level } from './words'

const GIVEN: Record<Level, number> = { exact: 4, alias: 3, close: 3, sound: 2, near: 1, none: -3 }
const FAMILY: Record<Level, number> = {
  exact: 3,
  alias: 2.5,
  close: 2.5,
  sound: 2,
  near: 0,
  none: -1,
}

const GIVEN_TEXT: Record<Level, string> = {
  exact: 'Same name',
  alias: 'Names that are often the same person',
  close: 'Very similar names',
  sound: 'Names that sound alike',
  near: 'Names that look alike',
  none: 'Different first names',
}
const FAMILY_TEXT: Record<Level, string> = {
  exact: 'Same family name',
  alias: 'Family names that are often the same',
  close: 'Very similar family names',
  sound: 'Family names that sound alike',
  near: '',
  none: 'Different family names',
}

/** A scored feature whose words are only written for pairs that are shown. */
export interface Evidence {
  name: FeatureName
  weight: number
  text: () => string
}

export interface Scored {
  score: number
  features: Evidence[]
}

export const spell = (features: readonly Evidence[]): MatchFeature[] =>
  features.map((f) => ({ name: f.name, weight: f.weight, text: f.text() }))

export interface ScoreContext {
  classes: LinkClasses
  hasLinks: boolean
}

const feature = (name: FeatureName, weight: number, text: () => string): Evidence => ({
  name,
  weight,
  text,
})

const gap = (x: Span, y: Span): number => Math.max(x.from - y.to, y.from - x.to)

/** More than a year between one person's birth and the other's death rules the pair out. */
const diedBeforeBorn = (born: Span | undefined, died: Span | undefined): boolean =>
  born !== undefined && died !== undefined && !born.open && !died.open && born.from > died.to + 1

/** The weight of two spans of years, before halving for deaths. */
const spanWeight = (x: Span, y: Span): number => {
  const overlap = x.from <= y.to && y.from <= x.to
  if (overlap) {
    if (x.open || y.open) return 0.5
    return x.from === x.to && y.from === y.to ? 3 : 1.5
  }
  if (x.open || y.open) return 0
  const years = gap(x, y)
  return years <= 5 ? -1 : years > 10 ? -4 : -2.5
}

const spanText = (what: string, x: Span, y: Span, weight: number): string => {
  const shown = x.text === y.text ? x.text : `${x.text} / ${y.text}`
  if (weight >= 3) return `${what} in the same year (${shown})`
  if (weight > 0) return `${what} about the same time (${shown})`
  return `${what} years apart (${shown})`
}

const roleOf = (sex: Relative['sex']): string =>
  sex === 'male' ? 'father' : sex === 'female' ? 'mother' : 'parent'

const sexConflict = (a: string, b: string): boolean => a !== 'unknown' && b !== 'unknown' && a !== b

const compatible = (x: Relative, y: Relative): boolean => {
  if (sexConflict(x.sex, y.sex)) return false
  if (x.birth && y.birth && !x.birth.open && !y.birth.open && gap(x.birth, y.birth) > 15) {
    return false
  }
  return sharesKey(x.keys, y.keys)
}

/** Hard rejections of the pair, before any scoring: sex, and dying before the other was born. */
export const rejected = (a: Profile, b: Profile): boolean =>
  sexConflict(a.sex, b.sex) || diedBeforeBorn(a.birth, b.death) || diedBeforeBorn(b.birth, a.death)

const possible = (xs: readonly Relative[], ys: readonly Relative[], cap: number): number => {
  let count = 0
  for (const x of xs) {
    if (ys.some((y) => compatible(x, y)) && ++count === cap) break
  }
  return count
}

/** The most the relatives can add. Exact when no links exist; looser when links may lift them. */
const relativesBound = (a: Profile, b: Profile, linked: boolean): number => {
  if (linked) {
    const parents = Math.min(a.parents.length, b.parents.length, 2) * 4
    const partners = Math.min(a.partners.length, b.partners.length, 3) * 4
    return parents + partners + Math.min(8, 4 * Math.min(a.children.length, b.children.length))
  }
  return (
    possible(a.parents, b.parents, 2) * 3 +
    possible(a.partners, b.partners, 3) * 2.5 +
    Math.min(4, 1.5 * possible(a.children, b.children, 3))
  )
}

/**
 * The evidence score of search-and-matching §3.1. Undefined when the pair cannot reach
 * `needed` even with every relative matching, which spares the costly part for most pairs.
 */
export const scorePair = (
  a: Profile,
  b: Profile,
  context: ScoreContext,
  needed: number,
): Scored | undefined => {
  const features: Evidence[] = []
  let score = 0
  const add = (f: Evidence): void => {
    features.push(f)
    score += f.weight
  }

  if (a.given.length > 0 && b.given.length > 0) {
    const best = bestPair(a.given, b.given)!
    const text = () =>
      best.level === 'none'
        ? `${GIVEN_TEXT.none} (${a.given[0]!.shown} / ${b.given[0]!.shown})`
        : `${GIVEN_TEXT[best.level]} (${shownPair(best.a, best.b)})`
    add(feature('given-name', GIVEN[best.level], text))
  }
  if (a.family.length > 0 && b.family.length > 0) {
    const best = bestPair(a.family, b.family)!
    const weight = FAMILY[best.level]
    if (weight !== 0) {
      const text = () =>
        best.level === 'none'
          ? `${FAMILY_TEXT.none} (${a.family[0]!.shown} / ${b.family[0]!.shown})`
          : `${FAMILY_TEXT[best.level]} (${shownPair(best.a, best.b)})`
      add(feature('family-name', weight, text))
    }
  }
  if (a.sex !== 'unknown' && a.sex === b.sex) {
    add(
      feature('sex', 0.5, () =>
        a.sex === 'male' ? 'Both are men' : a.sex === 'female' ? 'Both are women' : 'Same sex',
      ),
    )
  }
  const { birth: born, death: died } = a
  if (born && b.birth) {
    const other = b.birth
    const weight = spanWeight(born, other)
    if (weight !== 0) add(feature('birth', weight, () => spanText('Born', born, other, weight)))
  }
  if (died && b.death) {
    const other = b.death
    const weight = spanWeight(died, other) / 2
    if (weight !== 0) add(feature('death', weight, () => spanText('Died', died, other, weight * 2)))
  }
  placeFeature(a, b, add)

  if (score + relativesBound(a, b, context.hasLinks) < needed) return undefined

  relativeFeatures(a, b, context, add)
  return { score, features }
}

const placeFeature = (a: Profile, b: Profile, add: (f: Evidence) => void): void => {
  for (const [key, shown] of a.places.own) {
    if (b.places.own.has(key)) return add(feature('place', 1.5, () => `Same place (${shown})`))
  }
  for (const [key, shown] of a.places.own) {
    if (b.places.above.has(key)) return add(feature('place', 0.5, () => `Same area (${shown})`))
  }
  for (const [key, shown] of b.places.own) {
    if (a.places.above.has(key)) return add(feature('place', 0.5, () => `Same area (${shown})`))
  }
  for (const [key, shown] of a.places.above) {
    if (b.places.above.has(key)) return add(feature('place', 0.5, () => `Same area (${shown})`))
  }
}

const LINKED_CAP = 8

const relativeFeatures = (
  a: Profile,
  b: Profile,
  { classes }: ScoreContext,
  add: (f: Evidence) => void,
): void => {
  let linkedTotal = 0
  const addLinked = (what: string, x: Relative): void => {
    const weight = Math.min(4, LINKED_CAP - linkedTotal)
    if (weight <= 0) return
    linkedTotal += weight
    add(
      feature(
        'linked-relative',
        weight,
        () => `Their ${what} is already confirmed as the same person (${x.shown})`,
      ),
    )
  }

  const pair = (
    xs: readonly Relative[],
    ys: readonly Relative[],
  ): { matched: [Relative, Relative][]; linked: [Relative, Relative][] } => {
    const used = new Set<Relative>()
    const matched: [Relative, Relative][] = []
    const linked: [Relative, Relative][] = []
    for (const x of xs) {
      const same = ys.find((y) => !used.has(y) && classes.same(x.ref, y.ref))
      if (same) {
        used.add(same)
        linked.push([x, same])
        continue
      }
      const y = ys.find((y) => !used.has(y) && compatible(x, y))
      if (y) {
        used.add(y)
        matched.push([x, y])
      }
    }
    return { matched, linked }
  }

  const parents = pair(a.parents, b.parents)
  for (const [x, y] of parents.matched) {
    add(
      feature(
        'parent',
        3,
        () =>
          `Same ${roleOf(x.sex === 'unknown' ? y.sex : x.sex)} (${shownPair(x.given[0]!, y.given[0]!)})`,
      ),
    )
  }
  for (const [x] of parents.linked) addLinked(roleOf(x.sex), x)
  for (const role of ['male', 'female'] as const) {
    const xs = a.parents.filter((p) => p.sex === role)
    const ys = b.parents.filter((p) => p.sex === role)
    if (xs.length === 0 || ys.length === 0) continue
    const agreed = [...parents.matched, ...parents.linked].some(([x]) => x.sex === role)
    if (!agreed) {
      add(
        feature(
          'parent',
          -3,
          () => `Different ${roleOf(role)} (${xs[0]!.shown} / ${ys[0]!.shown})`,
        ),
      )
    }
  }

  const partners = pair(a.partners, b.partners)
  for (const [x, y] of partners.matched.slice(0, 3)) {
    add(feature('partner', 2.5, () => `Same partner (${shownPair(x.given[0]!, y.given[0]!)})`))
  }
  for (const [x] of partners.linked) addLinked('partner', x)

  const children = pair(a.children, b.children)
  const some = children.matched.slice(0, 2)
  if (some.length > 0) {
    const names = some.map(([x, y]) => shownPair(x.given[0]!, y.given[0]!)).join(', ')
    const weight = Math.min(4, 1.5 * children.matched.length)
    add(
      feature(
        'child',
        weight,
        () => `Same ${children.matched.length > 1 ? 'children' : 'child'} (${names})`,
      ),
    )
  }
  for (const [x] of children.linked.slice(0, 2)) addLinked('child', x)
}

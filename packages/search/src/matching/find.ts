import { createLinkClasses, pairKey, refKey, type PersonRef } from '@tawi/domain'
import { matchKeys } from '../keys'
import { buildProfiles, type Profile } from './profile'
import { rejected, scorePair, spell } from './score'
import {
  COULD_AT,
  LIKELY_AT,
  LIVING_AT,
  type MatchCandidate,
  type MatchFeature,
  type MatchInput,
} from './types'
import type { Word } from './words'

const DEFAULT_MAX_BLOCK_PAIRS = 20_000
const MAX_KEYS_PER_WORD = 6
const MAX_BLOCKS_PER_PERSON = 150

/** Spelling-variant and alias keys are strong; consonant and Metaphone keys are loose. */
const isStrong = (key: string): boolean => key.startsWith('v:') || key.startsWith('a:')

const keysOf = (word: Word): string[] => matchKeys(word.text).slice(0, MAX_KEYS_PER_WORD)

/**
 * Block keys of one person: any given-name key with a family key, with the father's given-name
 * key, or with a birth decade.
 */
export const blockKeysOf = (profile: Profile): string[] => {
  const given = [...new Set(profile.given.flatMap(keysOf))]
  if (given.length === 0) return []
  const family = [...new Set(profile.family.flatMap(keysOf))]
  const fathers = [
    ...new Set(
      profile.parents.filter((p) => p.sex !== 'female').flatMap((p) => p.given.flatMap(keysOf)),
    ),
  ]
  const decades = profile.birth
    ? [...new Set([Math.floor(profile.birth.from / 10), Math.floor(profile.birth.to / 10)])]
    : []
  const keys: string[] = []
  // Two loose keys (consonants, Metaphone) together would pair far too many people.
  for (const g of given) {
    const strongGiven = isStrong(g)
    for (const f of family) if (strongGiven || isStrong(f)) keys.push(`${g}|f:${f}`)
    for (const f of fathers) if (strongGiven || isStrong(f)) keys.push(`${g}|p:${f}`)
    if (strongGiven) for (const d of decades) keys.push(`${g}|d:${d}`)
  }
  return keys.slice(0, MAX_BLOCKS_PER_PERSON)
}

const sharedBlock = (a: readonly string[], b: readonly string[]): string => {
  const keys = new Set(b)
  return a.find((key) => keys.has(key)) ?? ''
}

const bandOf = (score: number): 'likely' | 'could' => (score >= LIKELY_AT ? 'likely' : 'could')

/** The best agreeing features in plain words, then the ones that disagree. */
const wording = (features: readonly MatchFeature[]) => {
  const agree = features.filter((f) => f.weight > 0).sort((x, y) => y.weight - x.weight)
  const explanation = agree.slice(0, 4).map((f) => f.text)
  const cautions = features.filter((f) => f.weight < 0).map((f) => f.text)
  return { explanation, cautions }
}

/**
 * Finds people who may be the same person in different trees (search-and-matching §3.1):
 * blocking, hard rejections, an evidence score, then bands. Never merges anything.
 */
export const findMatches = (input: MatchInput): MatchCandidate[] => {
  const { list, indexes } = buildProfiles(input.trees, input.now ?? new Date())
  const linkPairs = input.links ?? []
  const classes = createLinkClasses(indexes, linkPairs)
  const context = { classes, hasLinks: linkPairs.length > 0 }
  const maxPairs = input.maxBlockPairs ?? DEFAULT_MAX_BLOCK_PAIRS
  const focus = input.focus ? new Set(input.focus.map(refKey)) : undefined

  const blocks = new Map<string, number[]>()
  const blockKeys: string[][] = []
  for (const profile of list) {
    const own = [...new Set(blockKeysOf(profile))]
    blockKeys.push(own)
    for (const key of own) {
      const members = blocks.get(key)
      if (members) members.push(profile.index)
      else blocks.set(key, [profile.index])
    }
  }

  const total = list.length
  const seen = new Set<number>()
  for (const members of blocks.values()) {
    if (members.length < 2) continue
    const byTree = new Map<number, number[]>()
    for (const index of members) {
      const tree = list[index]!.tree
      const group = byTree.get(tree)
      if (group) group.push(index)
      else byTree.set(tree, [index])
    }
    if (byTree.size < 2) continue
    const groups = [...byTree.values()]
    let pairs = 0
    for (let i = 0; i < groups.length; i++) {
      for (let j = i + 1; j < groups.length; j++) pairs += groups[i]!.length * groups[j]!.length
    }
    if (pairs > maxPairs) continue
    for (let i = 0; i < groups.length; i++) {
      for (let j = i + 1; j < groups.length; j++) {
        for (const x of groups[i]!) {
          for (const y of groups[j]!) {
            const code = Math.min(x, y) * total + Math.max(x, y)
            seen.add(code)
          }
        }
      }
    }
  }

  const out: MatchCandidate[] = []
  for (const code of seen) {
    const a = list[Math.floor(code / total)]!
    const b = list[code % total]!
    if (focus && !focus.has(refKey(a.ref)) && !focus.has(refKey(b.ref))) continue
    if (input.notSame?.has(pairKey(a.ref, b.ref))) continue
    if (rejected(a, b)) continue
    if (classes.check(a.ref, b.ref) !== 'ok') continue
    const needed = a.living || b.living ? LIVING_AT : COULD_AT
    const scored = scorePair(a, b, context, needed)
    if (!scored || scored.score < needed) continue
    const spelled = spell(scored.features)
    const refs: [PersonRef, PersonRef] = a.tree <= b.tree ? [a.ref, b.ref] : [b.ref, a.ref]
    out.push({
      a: refs[0],
      b: refs[1],
      score: scored.score,
      band: bandOf(scored.score),
      features: spelled.sort((x, y) => Math.abs(y.weight) - Math.abs(x.weight)),
      ...wording(spelled),
      blockKey: sharedBlock(blockKeys[a.index]!, blockKeys[b.index]!),
    })
  }
  out.sort((x, y) => y.score - x.score || pairKey(x.a, x.b).localeCompare(pairKey(y.a, y.b)))
  return input.limit === undefined ? out : out.slice(0, input.limit)
}

/** Scores two chosen people, ignoring blocking and bands: for the compare card. */
export const compareTwo = (
  input: Pick<MatchInput, 'trees' | 'now' | 'links'>,
  a: PersonRef,
  b: PersonRef,
):
  | { score: number; features: MatchFeature[]; explanation: string[]; cautions: string[] }
  | undefined => {
  const { byKey, indexes } = buildProfiles(input.trees, input.now ?? new Date())
  const pa = byKey.get(refKey(a))
  const pb = byKey.get(refKey(b))
  if (!pa || !pb) return undefined
  const links = input.links ?? []
  const context = { classes: createLinkClasses(indexes, links), hasLinks: links.length > 0 }
  const scored = scorePair(pa, pb, context, -Infinity)
  if (!scored) return undefined
  const features = spell(scored.features)
  return { score: scored.score, features, ...wording(features) }
}

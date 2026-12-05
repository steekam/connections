import type { PersonRef, TreeId, TreeState } from '@tawi/domain'

export interface MatchTree {
  treeId: TreeId
  state: TreeState
}

export type FeatureName =
  | 'given-name'
  | 'family-name'
  | 'sex'
  | 'birth'
  | 'death'
  | 'place'
  | 'parent'
  | 'partner'
  | 'child'
  | 'linked-relative'

export interface MatchFeature {
  name: FeatureName
  /** log₂ likelihood-ratio weight; negative when the details disagree. */
  weight: number
  /** The finding in plain words: "Same name (Wanjiru / Wanjirũ)". */
  text: string
}

/** 'likely': score ≥ 12. 'could': 7 to 12 (9 to 12 when someone may be living). */
export type MatchBand = 'likely' | 'could'

export interface MatchCandidate {
  /** The person in the tree that comes first in the input. */
  a: PersonRef
  b: PersonRef
  score: number
  band: MatchBand
  /** Every feature that scored, strongest first. */
  features: MatchFeature[]
  /** The best agreeing features in plain words, for the card. */
  explanation: string[]
  /** Disagreeing features in plain words. */
  cautions: string[]
  blockKey: string
}

export interface MatchInput {
  /** Trees in priority order. Pairs are only made between different trees. */
  trees: readonly MatchTree[]
  /** Today, for deciding who may be living. */
  now?: Date
  /** Pair keys (`pairKey`) the user said are not the same person. */
  notSame?: ReadonlySet<string>
  /** Links in effect, in any state: they are never suggested again and raise their neighbours. */
  links?: readonly (readonly [PersonRef, PersonRef])[]
  /** Only candidates that include one of these people (incremental run after a sync). */
  focus?: readonly PersonRef[]
  /** Blocks that would compare more pairs than this are skipped. Default 20,000. */
  maxBlockPairs?: number
  /** Stop after this many candidates, best first. */
  limit?: number
}

export const LIKELY_AT = 12
export const COULD_AT = 7
export const LIVING_AT = 9

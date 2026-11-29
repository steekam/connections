import type { PersonId, UnionId } from '../ids'
import type { ParentLinkType } from '../records'
import type { KinshipNamer } from './naming/namer'

export type KinType =
  | 'self'
  | 'partner'
  | 'blood'
  | 'co-spouse'
  | 'step'
  | 'foster'
  | 'guardian'
  | 'co-parent'
  | 'in-law'
  /** No named relationship, only a chain of family and marriage ties. */
  | 'connected'

/** 'unknown' means "may be half": an other parent is not recorded. */
export type Halfness = 'full' | 'half' | 'unknown' | 'n/a'

export type Bond = 'marriage' | 'unknown' | 'cohabitation' | 'engagement'

/**
 * What the second person (B) is to the first (A), with no words in it. `up` counts generations
 * from A to the common ancestor and `down` from there to B; for 'in-law' they describe the blood
 * part of the route, and for 'step', 'foster' and 'guardian' they are (1,0) parent, (0,1) child
 * or (1,1) sibling.
 */
export interface Kinship {
  type: KinType
  up: number
  down: number
  halfness: Halfness
  /** Every route to the common ancestor passes through an adoption. */
  adopted: boolean
  /** Some step relies on a parent link of type 'unknown'. */
  unconfirmed: boolean
  /** The marriage that makes the tie ended in divorce or annulment. */
  former: boolean
  /** 'in-law' only. 'theirs': B is married to A's relative. 'yours': B is A's partner's relative. */
  marriage?: 'theirs' | 'yours'
  /** The union a 'partner', 'in-law', 'step' or 'co-spouse' tie rests on. */
  bond?: Bond
  /** 'co-spouse' only: the two marriages did not overlap, so these were never co-wives. */
  sequential?: boolean
}

export interface PathStep {
  personId: PersonId
  /** How this person is reached from the one before. Absent on the first step. */
  step?: 'parent' | 'child' | 'partner'
  /** The parent link used, for 'parent' and 'child' steps. */
  linkType?: ParentLinkType
  /** The union used, for 'partner' steps. */
  unionId?: UnionId
}

export interface Route {
  /** The common ancestor, or ancestral couple, of the blood part. Empty when there is none. */
  ancestors: PersonId[]
  /** From A to B. With an ancestral couple, the path goes through `ancestors[0]`. */
  path: PathStep[]
}

export interface Relationship {
  kin: Kinship
  /** What B is to A, in the namer's language: "second cousin once removed". */
  label: string
  /** One route, or several independent ones with the same name ("double first cousin"). */
  routes: [Route, ...Route[]]
  /** Genetic coefficient of relationship from these routes. 0 unless `kin.type` is blood or self. */
  r: number
  /** Steps along the first path; the main ranking key. */
  distance: number
}

export interface RelationshipReport {
  from: PersonId
  to: PersonId
  /** Every distinct way B is related to A, closest first. */
  relationships: Relationship[]
  /** Coefficient of relationship over every blood path, listed or not, at most 1. */
  r: number
  /** The total if every "may be half" relationship turned out to be full. */
  rUpperBound: number
  /** How many generations of ancestors are recorded for each person (0 to 12). */
  generations: { from: number; to: number }
  /** A depth, path or list limit was hit: there may be other, more distant connections. */
  truncated: boolean
  /** People on the way up who have more than two birth parents recorded. */
  conflicts: PersonId[]
}

export interface FinderOptions {
  /** Default: the English namer. */
  namer?: KinshipNamer
  /** Default 12. */
  maxGenerations?: number
  /** Listed paths only; `r` counts every path. Default 8. */
  maxPathsPerAncestor?: number
  /** Entries to list of each type, closest first. Default 100. `r` still counts the rest. */
  maxRelationships?: number
}

import { Result, Schema } from 'effect'
import {
  MediaAsset,
  MemberProfile,
  Note,
  ParentLink,
  Person,
  Place,
  SameAsLink,
  Source,
  TreeMeta,
  Union,
  type TreeState,
} from './records'
import { emptyTree } from './tree'

export type TreeCollection = Exclude<keyof TreeState, 'meta'>

/** A record that failed schema decoding. It is left out of the state, never deleted from storage. */
export interface DecodeProblem {
  collection: TreeCollection | 'meta'
  key: string
  message: string
  raw: unknown
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const errorText = (result: Result.Result<unknown, Schema.SchemaError>): string =>
  Result.isFailure(result) ? String(result.failure) : ''

const decodeCollection = <T>(
  schema: Schema.Codec<T, unknown>,
  collection: TreeCollection,
  raw: unknown,
  problems: DecodeProblem[],
  keyedById = true,
): Record<string, T> => {
  const out: Record<string, T> = {}
  if (raw === undefined) return out
  if (!isObject(raw)) {
    problems.push({ collection, key: '*', message: 'expected an object of records', raw })
    return out
  }
  const decode = Schema.decodeUnknownResult(schema)
  for (const [key, value] of Object.entries(raw)) {
    const result = decode(value)
    if (Result.isFailure(result)) {
      problems.push({ collection, key, message: errorText(result), raw: value })
      continue
    }
    const record = result.success
    if (keyedById && isObject(record) && record['id'] !== key) {
      problems.push({
        collection,
        key,
        message: `stored under ${key} but has a different id`,
        raw: value,
      })
      continue
    }
    out[key] = record
  }
  return out
}

/**
 * Decodes a decrypted tree record by record. One bad record does not fail the tree: it is
 * reported as a problem and left out, so the rest of the family still shows. Invariants
 * (three birth parents, cycles) are not checked here; run validateTree on the result.
 */
export const decodeTree = (input: unknown): { state: TreeState; problems: DecodeProblem[] } => {
  const problems: DecodeProblem[] = []
  const source = isObject(input) ? input : {}
  const meta = Schema.decodeUnknownResult(TreeMeta)(source['meta'])
  if (Result.isFailure(meta)) {
    problems.push({
      collection: 'meta',
      key: 'meta',
      message: errorText(meta),
      raw: source['meta'],
    })
  }
  const state: TreeState = {
    meta: Result.isSuccess(meta) ? meta.success : emptyTree('').meta,
    persons: decodeCollection(Person, 'persons', source['persons'], problems),
    unions: decodeCollection(Union, 'unions', source['unions'], problems),
    parentLinks: decodeCollection(ParentLink, 'parentLinks', source['parentLinks'], problems),
    places: decodeCollection(Place, 'places', source['places'], problems),
    sources: decodeCollection(Source, 'sources', source['sources'], problems),
    notes: decodeCollection(Note, 'notes', source['notes'], problems),
    media: decodeCollection(MediaAsset, 'media', source['media'], problems),
    sameAsLinks: decodeCollection(SameAsLink, 'sameAsLinks', source['sameAsLinks'], problems),
    profiles: decodeCollection(MemberProfile, 'profiles', source['profiles'], problems, false),
  }
  return { state, problems }
}

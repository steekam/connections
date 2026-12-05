export {
  createSearchIndex,
  loadSearchIndex,
  DEFAULT_LIMIT,
  INDEX_VERSION,
  type PersonKey,
  type SearchHit,
  type SearchIndex,
  type SearchIndexOptions,
  type SearchOptions,
  type SerialisedSearchIndex,
  type TreeChanges,
} from './searchIndex'
export { type MatchField, type MatchKind } from './match'
export { type MatchedWord } from './rank'
export { type Transliterate } from './entries'
export { nameWords, normaliseName } from './normalise'
export { consonantKey, metaphoneKeys, variantKey } from './keys'
export { aliasIds } from './aliases'
export * from './matching'

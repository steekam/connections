import { Schema } from 'effect'

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const ID_PATTERN = /^[0-7][0-9A-HJKMNP-TV-Z]{25}$/

// Web Crypto exists in browsers, Workers and Node; declared here so consumers need no DOM lib.
declare const crypto: { getRandomValues: (bytes: Uint8Array) => Uint8Array }

/** A random 128-bit id in Crockford base32 (26 characters). */
export const IdString = Schema.String.check(
  Schema.isPattern(ID_PATTERN, { message: 'expected a 26-character base32 id' }),
)

export const PersonId = IdString.pipe(Schema.brand('PersonId'))
export const UnionId = IdString.pipe(Schema.brand('UnionId'))
export const ParentLinkId = IdString.pipe(Schema.brand('ParentLinkId'))
export const PlaceId = IdString.pipe(Schema.brand('PlaceId'))
export const SourceId = IdString.pipe(Schema.brand('SourceId'))
export const NoteId = IdString.pipe(Schema.brand('NoteId'))
export const MediaId = IdString.pipe(Schema.brand('MediaId'))
export const NameId = IdString.pipe(Schema.brand('NameId'))
export const EventId = IdString.pipe(Schema.brand('EventId'))
export const TreeId = IdString.pipe(Schema.brand('TreeId'))
export const AccountId = IdString.pipe(Schema.brand('AccountId'))
export const DeviceId = IdString.pipe(Schema.brand('DeviceId'))
export const SuggestionId = IdString.pipe(Schema.brand('SuggestionId'))
export const SameAsLinkId = IdString.pipe(Schema.brand('SameAsLinkId'))
export const SameAsProposalId = IdString.pipe(Schema.brand('SameAsProposalId'))

export type PersonId = typeof PersonId.Type
export type UnionId = typeof UnionId.Type
export type ParentLinkId = typeof ParentLinkId.Type
export type PlaceId = typeof PlaceId.Type
export type SourceId = typeof SourceId.Type
export type NoteId = typeof NoteId.Type
export type MediaId = typeof MediaId.Type
export type NameId = typeof NameId.Type
export type EventId = typeof EventId.Type
export type TreeId = typeof TreeId.Type
export type AccountId = typeof AccountId.Type
export type DeviceId = typeof DeviceId.Type
export type SuggestionId = typeof SuggestionId.Type
export type SameAsLinkId = typeof SameAsLinkId.Type
export type SameAsProposalId = typeof SameAsProposalId.Type

/** ISO 8601 instant in UTC, e.g. "2026-11-28T18:00:00Z". */
export const IsoInstant = Schema.String
export type IsoInstant = typeof IsoInstant.Type

/** Id type for each record kind, used by id sources. */
export interface IdKinds {
  person: PersonId
  union: UnionId
  parentLink: ParentLinkId
  place: PlaceId
  source: SourceId
  note: NoteId
  media: MediaId
  name: NameId
  event: EventId
  tree: TreeId
  account: AccountId
  device: DeviceId
  suggestion: SuggestionId
  sameAs: SameAsLinkId
  sameAsProposal: SameAsProposalId
}

export type IdKind = keyof IdKinds

/** Encodes 16 bytes as 26 Crockford base32 characters (the top two bits are always zero). */
export const encodeId = (bytes: Uint8Array): string => {
  if (bytes.length !== 16) throw new RangeError('an id needs exactly 16 bytes')
  let value = 0n
  for (const byte of bytes) value = (value << 8n) | BigInt(byte)
  let out = ''
  for (let i = 0; i < 26; i++) {
    out = ALPHABET.charAt(Number(value & 31n)) + out
    value >>= 5n
  }
  return out
}

export const isId = (value: unknown): value is string =>
  typeof value === 'string' && ID_PATTERN.test(value)

// Brands are compile-time only; a freshly encoded id always matches IdString.
const tag = <K extends IdKind>(value: string): IdKinds[K] => value as IdKinds[K]

/** Creates a fresh random id with the platform CSPRNG. */
export const newId = <K extends IdKind>(_kind: K): IdKinds[K] =>
  tag<K>(encodeId(crypto.getRandomValues(new Uint8Array(16))))

/** Tags an existing id string. Throws RangeError if it is not a valid id. */
export const asId = <K extends IdKind>(_kind: K, value: string): IdKinds[K] => {
  if (!isId(value)) throw new RangeError(`not a valid id: ${value}`)
  return tag<K>(value)
}

export interface IdSource {
  next: <K extends IdKind>(kind: K) => IdKinds[K]
}

export const randomIds: IdSource = { next: newId }

export interface SeededIds extends IdSource {
  /** A float in [0, 1) from the same stream, for generators that need randomness. */
  random: () => number
}

/** Deterministic id source for fixtures and tests (mulberry32). Never use it for real records. */
export const seededIds = (seed: number): SeededIds => {
  let state = seed >>> 0
  const nextUint32 = (): number => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return (t ^ (t >>> 14)) >>> 0
  }
  return {
    next: <K extends IdKind>(_kind: K) => {
      const bytes = new Uint8Array(16)
      const view = new DataView(bytes.buffer)
      for (let i = 0; i < 4; i++) view.setUint32(i * 4, nextUint32())
      return tag<K>(encodeId(bytes))
    },
    random: () => nextUint32() / 2 ** 32,
  }
}

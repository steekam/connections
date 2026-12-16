import { Schema } from 'effect'
import { Calendar, FuzzyDate } from './dates'
import {
  AccountId,
  EventId,
  IsoInstant,
  MediaId,
  NameId,
  NoteId,
  ParentLinkId,
  PersonId,
  PlaceId,
  SameAsLinkId,
  SourceId,
  TreeId,
  UnionId,
} from './ids'
import { PersonName } from './names'

export const Sex = Schema.Literals(['female', 'male', 'intersex', 'unknown'])
export type Sex = typeof Sex.Type

export const LifeStatus = Schema.Literals(['living', 'deceased', 'unknown'])
export type LifeStatus = typeof LifeStatus.Type

export const CitationQuality = Schema.Literals(['primary', 'secondary', 'hearsay'])
export type CitationQuality = typeof CitationQuality.Type

/** A pointer from a record to a Source, e.g. "Told by grandmother Njeri, 2026". */
export const Citation = Schema.Struct({
  sourceId: SourceId,
  detail: Schema.optionalKey(Schema.String),
  quality: CitationQuality,
})
export type Citation = typeof Citation.Type

export const LifeEventType = Schema.Literals([
  'birth',
  'death',
  'burial',
  'baptism',
  'initiation',
  'migration',
  'residence',
  'education',
  'occupation',
  'military',
  'other',
])
export type LifeEventType = typeof LifeEventType.Type

export const LifeEvent = Schema.Struct({
  type: LifeEventType,
  date: Schema.optionalKey(FuzzyDate),
  placeId: Schema.optionalKey(PlaceId),
  description: Schema.optionalKey(Schema.String),
  citations: Schema.optionalKey(Schema.Array(Citation)),
})
export type LifeEvent = typeof LifeEvent.Type

export const MediaRole = Schema.Literals(['portrait', 'document', 'photo', 'audio'])
export type MediaRole = typeof MediaRole.Type

/** Normalised x, y, width, height, each 0..1. */
export const Box = Schema.Tuple([Schema.Finite, Schema.Finite, Schema.Finite, Schema.Finite])
export type Box = typeof Box.Type

/** A person's link to a photo or document stored as a MediaAsset. */
export const MediaRef = Schema.Struct({
  mediaId: MediaId,
  role: MediaRole,
  regions: Schema.optionalKey(Schema.Array(Schema.Struct({ box: Box }))),
})
export type MediaRef = typeof MediaRef.Type

/** `undone`: the record was added and then undone, so it was never really part of the family. */
export const Tombstone = Schema.Struct({
  by: AccountId,
  at: IsoInstant,
  undone: Schema.optionalKey(Schema.Literal(true)),
})
export type Tombstone = typeof Tombstone.Type

/** Well-known keys of Person.facts. Other keys are allowed. */
export type KnownFactKey = 'clan' | 'ageSet' | 'religion' | 'occupation' | 'totem'

/** Unknown GEDCOM tags and other imported data that must survive a round trip. */
export const Extensions = Schema.Record(Schema.String, Schema.String)
export type Extensions = typeof Extensions.Type

export const Person = Schema.Struct({
  id: PersonId,
  names: Schema.Record(NameId, PersonName),
  /** Required unless isPlaceholder (a review check, not a decode failure). */
  primaryNameId: Schema.optionalKey(NameId),
  sex: Sex,
  gender: Schema.optionalKey(Schema.String),
  lifeStatus: LifeStatus,
  events: Schema.Record(EventId, LifeEvent),
  /** Keyed by KnownFactKey where one fits, e.g. facts.clan. */
  facts: Schema.Record(Schema.String, Schema.String),
  mediaRefs: Schema.Record(MediaId, MediaRef),
  citations: Schema.Array(Citation),
  /** "Unknown father of Ann and Ben": groups children who share a parent nobody can name. */
  isPlaceholder: Schema.Boolean,
  /** Kept from members without details access, with every link that touches them (brief 29). */
  hidden: Schema.optionalKey(Schema.Boolean),
  createdBy: AccountId,
  createdAt: IsoInstant,
  removed: Schema.optionalKey(Tombstone),
  extensions: Schema.optionalKey(Extensions),
})
export type Person = typeof Person.Type

export const UnionKind = Schema.Literals([
  'marriage-civil',
  'marriage-religious',
  'marriage-customary',
  'cohabitation',
  'engagement',
  'unknown',
])
export type UnionKind = typeof UnionKind.Type

export const UnionStatus = Schema.Literals([
  'ongoing',
  'separated',
  'divorced',
  'widowed',
  'annulled',
  'unknown',
])
export type UnionStatus = typeof UnionStatus.Type

/** A partnership between exactly two people. Polygamy is several unions sharing one partner. */
export const Union = Schema.Struct({
  id: UnionId,
  partnerA: PersonId,
  partnerB: PersonId,
  kind: UnionKind,
  status: UnionStatus,
  start: Schema.optionalKey(FuzzyDate),
  end: Schema.optionalKey(FuzzyDate),
  placeId: Schema.optionalKey(PlaceId),
  /** 1 = first spouse of partnerA among partnerA's unions. */
  rankForA: Schema.optionalKey(Schema.Number),
  rankForB: Schema.optionalKey(Schema.Number),
  citations: Schema.Array(Citation),
  removed: Schema.optionalKey(Tombstone),
  extensions: Schema.optionalKey(Extensions),
})
export type Union = typeof Union.Type

export const ParentLinkType = Schema.Literals([
  'biological',
  'adopted',
  'step',
  'foster',
  'guardian',
  'unknown',
])
export type ParentLinkType = typeof ParentLinkType.Type

export const LinkConfidence = Schema.Literals(['confirmed', 'probable', 'possible'])
export type LinkConfidence = typeof LinkConfidence.Type

/** "parentId is a parent of childId", with its own type per parent. */
export const ParentLink = Schema.Struct({
  id: ParentLinkId,
  childId: PersonId,
  parentId: PersonId,
  type: ParentLinkType,
  /** The union the child belongs to; groups a polygamous household's children by mother. */
  unionId: Schema.optionalKey(UnionId),
  start: Schema.optionalKey(FuzzyDate),
  end: Schema.optionalKey(FuzzyDate),
  confidence: LinkConfidence,
  citations: Schema.Array(Citation),
  removed: Schema.optionalKey(Tombstone),
  extensions: Schema.optionalKey(Extensions),
})
export type ParentLink = typeof ParentLink.Type

export const PlaceAltName = Schema.Struct({
  name: Schema.String,
  lang: Schema.optionalKey(Schema.String),
  from: Schema.optionalKey(FuzzyDate),
  to: Schema.optionalKey(FuzzyDate),
})
export type PlaceAltName = typeof PlaceAltName.Type

export const Place = Schema.Struct({
  id: PlaceId,
  name: Schema.String,
  /** country, county, village, parish… */
  kind: Schema.optionalKey(Schema.String),
  parentPlaceId: Schema.optionalKey(PlaceId),
  altNames: Schema.Array(PlaceAltName),
  geo: Schema.optionalKey(
    Schema.Struct({ lat: Schema.Finite, lon: Schema.Finite, precisionKm: Schema.Finite }),
  ),
})
export type Place = typeof Place.Type

export const SourceKind = Schema.Literals([
  'oral',
  'document',
  'certificate',
  'register',
  'book',
  'web',
])
export type SourceKind = typeof SourceKind.Type

export const Source = Schema.Struct({
  id: SourceId,
  title: Schema.String,
  kind: SourceKind,
  author: Schema.optionalKey(Schema.String),
  date: Schema.optionalKey(FuzzyDate),
  mediaIds: Schema.Array(MediaId),
})
export type Source = typeof Source.Type

export const NoteAbout = Schema.Union([
  Schema.Struct({ kind: Schema.Literal('person'), id: PersonId }),
  Schema.Struct({ kind: Schema.Literal('union'), id: UnionId }),
  Schema.Struct({ kind: Schema.Literal('tree'), id: TreeId }),
])
export type NoteAbout = typeof NoteAbout.Type

/** A free-text note. In Yjs the body is a Y.XmlFragment; here it is plain text, one paragraph per line. */
export const Note = Schema.Struct({
  id: NoteId,
  about: NoteAbout,
  author: AccountId,
  createdAt: IsoInstant,
  body: Schema.String,
})
export type Note = typeof Note.Type

/** Photo, document or audio metadata. The bytes are an encrypted blob in R2. */
export const MediaAsset = Schema.Struct({
  id: MediaId,
  blobId: Schema.String,
  /** The blob's secretstream key, sealed under the tree key (`sealBlobKey` in @tawi/crypto). */
  blobKey: Schema.Uint8Array,
  /**
   * Hash of the encrypted blob (`encryptBlob` in @tawi/crypto), checked before decrypting. Every
   * member can derive the blob key, so only this hash, in a signed update, says which bytes the
   * editor added.
   */
  blobHash: Schema.Uint8Array,
  mime: Schema.String,
  byteLength: Schema.Int,
  width: Schema.optionalKey(Schema.Int),
  height: Schema.optionalKey(Schema.Int),
  durationMs: Schema.optionalKey(Schema.Finite),
  thumbnail: Schema.optionalKey(
    Schema.Struct({
      blobId: Schema.String,
      blobKey: Schema.Uint8Array,
      blobHash: Schema.Uint8Array,
      width: Schema.Int,
      height: Schema.Int,
    }),
  ),
  takenAt: Schema.optionalKey(FuzzyDate),
  caption: Schema.optionalKey(Schema.String),
  people: Schema.Record(PersonId, Schema.Struct({ box: Schema.optionalKey(Box) })),
})
export type MediaAsset = typeof MediaAsset.Type

/** The minimum a reviewer in one tree sees about a person in another. */
export const PersonSummary = Schema.Struct({
  name: Schema.String,
  birth: Schema.optionalKey(FuzzyDate),
  death: Schema.optionalKey(FuzzyDate),
  parents: Schema.Array(Schema.String),
})
export type PersonSummary = typeof PersonSummary.Type

/** An approved same-person link, written into one tree. */
export const SameAsLink = Schema.Struct({
  id: SameAsLinkId,
  localPersonId: PersonId,
  /** Sealed PersonRef of the other tree's person (crypto-design §8). */
  remote: Schema.Uint8Array,
  remoteSummary: PersonSummary,
  proposedBy: AccountId,
  approvedBy: AccountId,
  approvedAt: IsoInstant,
  removed: Schema.optionalKey(Tombstone),
})
export type SameAsLink = typeof SameAsLink.Type

export const TreeSettings = Schema.Struct({
  nameOrder: Schema.Literals(['given-first', 'family-first']),
  defaultCalendar: Calendar,
  /** Half-width of "about" dates in years. */
  aboutWindowYears: Schema.Finite,
  /** People with unknown status born longer ago than this are treated as deceased. */
  presumeDeceasedAfterYears: Schema.Finite,
})
export type TreeSettings = typeof TreeSettings.Type

export const DEFAULT_TREE_SETTINGS: TreeSettings = {
  nameOrder: 'given-first',
  defaultCalendar: 'gregorian',
  aboutWindowYears: 5,
  presumeDeceasedAfterYears: 100,
}

export const TreeMeta = Schema.Struct({
  schemaVersion: Schema.Int,
  title: Schema.String,
  rootPersonId: Schema.optionalKey(PersonId),
  settings: TreeSettings,
})
export type TreeMeta = typeof TreeMeta.Type

export const MemberProfile = Schema.Struct({
  displayName: Schema.String,
  photoMediaId: Schema.optionalKey(MediaId),
})
export type MemberProfile = typeof MemberProfile.Type

export const SCHEMA_VERSION = 1

/** The decrypted content of one tree document. */
export const TreeState = Schema.Struct({
  meta: TreeMeta,
  persons: Schema.Record(PersonId, Person),
  unions: Schema.Record(UnionId, Union),
  parentLinks: Schema.Record(ParentLinkId, ParentLink),
  places: Schema.Record(PlaceId, Place),
  sources: Schema.Record(SourceId, Source),
  notes: Schema.Record(NoteId, Note),
  media: Schema.Record(MediaId, MediaAsset),
  sameAsLinks: Schema.Record(SameAsLinkId, SameAsLink),
  profiles: Schema.Record(AccountId, MemberProfile),
})
export type TreeState = typeof TreeState.Type

export const RecordKind = Schema.Literals(['person', 'union', 'parentLink'])
export type RecordKind = typeof RecordKind.Type

export type RecordRef =
  | { kind: 'person'; id: PersonId }
  | { kind: 'union'; id: UnionId }
  | { kind: 'parentLink'; id: ParentLinkId }
  | { kind: 'place'; id: PlaceId }
  | { kind: 'sameAsLink'; id: SameAsLinkId }

const clearable = <S extends Schema.Top>(schema: S) => Schema.optionalKey(Schema.NullOr(schema))

/**
 * An edit to a person. An absent field stays, null clears an optional field. The names, events,
 * facts and mediaRefs maps merge key by key (null removes that key), so a stale suggestion never
 * drops entries someone else added. Removal goes through removeRecord.
 */
export const PersonPatch = Schema.Struct({
  names: Schema.optionalKey(Schema.Record(NameId, Schema.NullOr(PersonName))),
  primaryNameId: clearable(NameId),
  sex: Schema.optionalKey(Sex),
  gender: clearable(Schema.String),
  lifeStatus: Schema.optionalKey(LifeStatus),
  events: Schema.optionalKey(Schema.Record(EventId, Schema.NullOr(LifeEvent))),
  facts: Schema.optionalKey(Schema.Record(Schema.String, Schema.NullOr(Schema.String))),
  mediaRefs: Schema.optionalKey(Schema.Record(MediaId, Schema.NullOr(MediaRef))),
  citations: Schema.optionalKey(Schema.Array(Citation)),
  isPlaceholder: Schema.optionalKey(Schema.Boolean),
  hidden: Schema.optionalKey(Schema.Boolean),
  extensions: clearable(Extensions),
})
export type PersonPatch = typeof PersonPatch.Type

export const UnionPatch = Schema.Struct({
  partnerA: Schema.optionalKey(PersonId),
  partnerB: Schema.optionalKey(PersonId),
  kind: Schema.optionalKey(UnionKind),
  status: Schema.optionalKey(UnionStatus),
  start: clearable(FuzzyDate),
  end: clearable(FuzzyDate),
  placeId: clearable(PlaceId),
  rankForA: clearable(Schema.Number),
  rankForB: clearable(Schema.Number),
  citations: Schema.optionalKey(Schema.Array(Citation)),
  extensions: clearable(Extensions),
})
export type UnionPatch = typeof UnionPatch.Type

export const ParentLinkPatch = Schema.Struct({
  childId: Schema.optionalKey(PersonId),
  parentId: Schema.optionalKey(PersonId),
  type: Schema.optionalKey(ParentLinkType),
  unionId: clearable(UnionId),
  start: clearable(FuzzyDate),
  end: clearable(FuzzyDate),
  confidence: Schema.optionalKey(LinkConfidence),
  citations: Schema.optionalKey(Schema.Array(Citation)),
  extensions: clearable(Extensions),
})
export type ParentLinkPatch = typeof ParentLinkPatch.Type

/** Roles in a tree. Owners and editors write the document; viewers only suggest. */
export const MemberRole = Schema.Literals(['owner', 'editor', 'viewer'])
export type MemberRole = typeof MemberRole.Type

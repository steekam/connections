/**
 * How domain records are stored inside the Yjs documents: one or two letter keys, numbers for
 * the fixed word lists, defaults left out. Unknown keys pass through under their own names, so
 * an older app keeps what a newer one wrote. Add new words to a list only at its end.
 */
export type Plain = Record<string, unknown>

type Codec = { enc: (value: unknown) => unknown; dec: (stored: unknown) => unknown }

export const isObject = (value: unknown): value is Plain =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  !(value instanceof Uint8Array)

const definedKeys = (value: Plain): string[] =>
  Object.keys(value).filter((k) => value[k] !== undefined)

export const same = (a: unknown, b: unknown): boolean => {
  if (Object.is(a, b)) return true
  if (Array.isArray(a)) {
    return Array.isArray(b) && a.length === b.length && a.every((v, i) => same(v, b[i]))
  }
  if (a instanceof Uint8Array) {
    return b instanceof Uint8Array && a.length === b.length && a.every((v, i) => v === b[i])
  }
  if (!isObject(a) || !isObject(b)) return false
  const keys = definedKeys(a)
  return keys.length === definedKeys(b).length && keys.every((k) => same(a[k], b[k]))
}

export const withoutUndefined = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(withoutUndefined)
  if (!isObject(value)) return value
  return Object.fromEntries(definedKeys(value).map((k) => [k, withoutUndefined(value[k])]))
}

const asIs: Codec = { enc: withoutUndefined, dec: (stored) => stored }

const words = (list: readonly string[]): Codec => ({
  enc: (value) => {
    const index = list.indexOf(value as string)
    return index < 0 ? value : index
  },
  dec: (stored) => (typeof stored === 'number' ? (list[stored] ?? stored) : stored),
})

const listOf = (item: Codec): Codec => ({
  enc: (value) => (Array.isArray(value) ? value.map(item.enc) : value),
  dec: (stored) => (Array.isArray(stored) ? stored.map(item.dec) : stored),
})

type Field = { key: string; codec?: Codec; fallback?: unknown }

type Struct = Codec & {
  enc: (value: unknown) => unknown
  /** Without defaults, because a record in the details document holds only some fields. */
  partial: (stored: unknown) => unknown
}

/** A default of its own for every record. */
const fresh = (value: unknown): unknown =>
  Array.isArray(value) ? [...value] : isObject(value) ? { ...value } : value

const struct = (fields: Record<string, Field>): Struct => {
  const byKey = new Map(Object.entries(fields).map(([name, field]) => [field.key, { name, field }]))
  const fallbacks = Object.entries(fields).filter(([, field]) => field.fallback !== undefined)
  const partial = (stored: unknown): unknown => {
    if (!isObject(stored)) return stored
    const out: Plain = {}
    for (const key in stored) {
      const known = byKey.get(key)
      const value = stored[key]
      if (known) out[known.name] = known.field.codec ? known.field.codec.dec(value) : value
      else out[key] = value
    }
    return out
  }
  return {
    enc: (value) => {
      if (!isObject(value)) return value
      const out: Plain = {}
      for (const name in value) {
        const item = value[name]
        if (item === undefined) continue
        const field = Object.hasOwn(fields, name) ? fields[name] : undefined
        if (!field) out[name] = withoutUndefined(item)
        else if (field.fallback === undefined || !same(item, field.fallback)) {
          out[field.key] = (field.codec ?? asIs).enc(item)
        }
      }
      return out
    },
    partial,
    dec: (stored) => {
      const out = partial(stored)
      if (isObject(out)) {
        for (const [name, field] of fallbacks) out[name] ??= fresh(field.fallback)
      }
      return out
    },
  }
}

/** ISO instants take 8 bytes as a number, when the number gives back the same text. */
const instant: Codec = {
  enc: (value) => {
    if (typeof value !== 'string') return value
    const time = Date.parse(value)
    return Number.isNaN(time) || instantText(time) !== value ? value : time
  },
  dec: (stored) => (typeof stored === 'number' ? instantText(stored) : stored),
}
const instantText = (time: number): string => new Date(time).toISOString().replace('.000Z', 'Z')

/** `{y, m, d}` as `[y, m, d]`. */
const partialDate: Codec = {
  enc: (value) => {
    if (!isObject(value)) return value
    const { y, m, d, ...rest } = value
    const parts = d !== undefined ? [y, m, d] : m !== undefined ? [y, m] : [y]
    return definedKeys(rest).length > 0 || parts.includes(undefined)
      ? withoutUndefined(value)
      : parts
  },
  dec: (stored) => {
    if (!Array.isArray(stored)) return stored
    const [y, m, d] = stored as unknown[]
    return { y, ...(m === undefined ? {} : { m }), ...(d === undefined ? {} : { d }) }
  },
}

const fuzzyDate = struct({
  kind: {
    key: 'k',
    codec: words(['exact', 'about', 'before', 'after', 'between', 'estimated', 'unknown']),
  },
  start: { key: 'a', codec: partialDate },
  end: { key: 'b', codec: partialDate },
  calendar: {
    key: 'c',
    codec: words(['gregorian', 'julian', 'ethiopian', 'hijri', 'hebrew']),
    fallback: 'gregorian',
  },
  text: { key: 't' },
})

const partType = words([
  'given',
  'family',
  'clan',
  'patronymic',
  'matronymic',
  'baptismal',
  'nickname',
  'maiden',
  'honorific',
  'particle',
  'generation',
  'other',
])

/** `{type, value}` as `[type, value]`. */
const namePart: Codec = {
  enc: (value) => {
    if (!isObject(value)) return value
    const { type, value: text, ...rest } = value
    return definedKeys(rest).length > 0
      ? withoutUndefined({ type, value: text, ...rest })
      : [partType.enc(type), text]
  },
  dec: (stored) =>
    Array.isArray(stored) ? { type: partType.dec(stored[0]), value: stored[1] as unknown } : stored,
}

export const personName = struct({
  kind: {
    key: 'k',
    codec: words([
      'birth',
      'married',
      'baptismal',
      'religious',
      'nickname',
      'alias',
      'clan',
      'initiation',
      'other',
    ]),
  },
  parts: { key: 'p', codec: listOf(namePart) },
  script: { key: 's' },
  lang: { key: 'l' },
  displayOrder: { key: 'o' },
  validFrom: { key: 'f', codec: fuzzyDate },
  validTo: { key: 't', codec: fuzzyDate },
})

export const nameDates = struct({
  validFrom: { key: 'f', codec: fuzzyDate },
  validTo: { key: 't', codec: fuzzyDate },
})

export const citation = struct({
  sourceId: { key: 's' },
  detail: { key: 'd' },
  quality: { key: 'q', codec: words(['primary', 'secondary', 'hearsay']) },
})

const citations: Field = { key: 'c', codec: listOf(citation), fallback: [] }

export const lifeEvent = struct({
  type: {
    key: 't',
    codec: words([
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
    ]),
  },
  date: { key: 'd', codec: fuzzyDate },
  placeId: { key: 'p' },
  description: { key: 'x' },
  citations: { key: 'c', codec: listOf(citation) },
})

export const mediaRef = struct({
  mediaId: { key: 'i' },
  role: { key: 'r', codec: words(['portrait', 'document', 'photo', 'audio']) },
  regions: { key: 'g' },
})

const tombstone = struct({ by: { key: 'b' }, at: { key: 'a', codec: instant } })
const removed: Field = { key: 'x', codec: tombstone }
const extensions: Field = { key: 'X' }

/** A person's own fields. The maps and the citations get a key per entry (see `person.ts`). */
export const personScalar = struct({
  sex: { key: 's', codec: words(['female', 'male', 'intersex', 'unknown']) },
  lifeStatus: { key: 'l', codec: words(['living', 'deceased', 'unknown']) },
  gender: { key: 'g' },
  primaryNameId: { key: 'p' },
  isPlaceholder: { key: 'h', fallback: false },
  hidden: { key: 'H', fallback: false },
  createdBy: { key: 'cb' },
  createdAt: { key: 'ca', codec: instant },
  removed,
  extensions,
})

const sourceId: Field = { key: 'p' }

export const records = {
  meta: struct({
    schemaVersion: { key: 'v' },
    title: { key: 't' },
    rootPersonId: { key: 'r' },
    settings: { key: 's' },
  }),
  unions: struct({
    partnerA: { key: 'a' },
    partnerB: { key: 'b' },
    kind: {
      key: 'k',
      codec: words([
        'marriage-civil',
        'marriage-religious',
        'marriage-customary',
        'cohabitation',
        'engagement',
        'unknown',
      ]),
    },
    status: {
      key: 's',
      codec: words(['ongoing', 'separated', 'divorced', 'widowed', 'annulled', 'unknown']),
    },
    start: { key: 'f', codec: fuzzyDate },
    end: { key: 't', codec: fuzzyDate },
    placeId: { key: 'p' },
    rankForA: { key: 'A' },
    rankForB: { key: 'B' },
    citations,
    removed,
    extensions,
  }),
  parentLinks: struct({
    childId: { key: 'c' },
    parentId: sourceId,
    type: {
      key: 't',
      codec: words(['biological', 'adopted', 'step', 'foster', 'guardian', 'unknown']),
    },
    unionId: { key: 'u' },
    start: { key: 'f', codec: fuzzyDate },
    end: { key: 'e', codec: fuzzyDate },
    confidence: {
      key: 'q',
      codec: words(['confirmed', 'probable', 'possible']),
      fallback: 'confirmed',
    },
    citations: { ...citations, key: 'i' },
    removed,
    extensions,
  }),
  places: struct({
    name: { key: 'n' },
    kind: { key: 'k' },
    parentPlaceId: { key: 'p' },
    altNames: { key: 'a', fallback: [] },
    geo: { key: 'g' },
  }),
  sources: struct({
    title: { key: 't' },
    kind: {
      key: 'k',
      codec: words(['oral', 'document', 'certificate', 'register', 'book', 'web']),
    },
    author: { key: 'a' },
    date: { key: 'd', codec: fuzzyDate },
    mediaIds: { key: 'm', fallback: [] },
  }),
  media: struct({
    blobId: { key: 'b' },
    blobKey: { key: 'k' },
    blobHash: { key: 'h' },
    mime: { key: 'm' },
    byteLength: { key: 'l' },
    width: { key: 'w' },
    height: { key: 'ht' },
    durationMs: { key: 'd' },
    thumbnail: { key: 't' },
    takenAt: { key: 'at', codec: fuzzyDate },
    caption: { key: 'c' },
    people: { key: 'o', fallback: {} },
  }),
  sameAsLinks: struct({
    localPersonId: { key: 'l' },
    remote: { key: 'r' },
    remoteSummary: { key: 's' },
    proposedBy: { key: 'pb' },
    approvedBy: { key: 'ab' },
    approvedAt: { key: 'at', codec: instant },
    removed,
  }),
  profiles: struct({ displayName: { key: 'n' }, photoMediaId: { key: 'p' } }),
  notes: struct({
    about: {
      key: 'a',
      codec: struct({ kind: { key: 'k' }, id: { key: 'i' } }),
    },
    author: { key: 'u' },
    createdAt: { key: 'c', codec: instant },
  }),
}

export type CollectionName = Exclude<keyof typeof records, 'meta'>

/** Root names in each document. */
export const ROOT = {
  meta: 'm',
  persons: 'p',
  unions: 'u',
  parentLinks: 'l',
  places: 'g',
  sources: 's',
  notes: 'n',
  media: 'a',
  sameAsLinks: 'x',
  profiles: 'f',
} as const satisfies Record<'meta' | 'persons' | CollectionName, string>

export const PLAIN_COLLECTIONS = [
  'unions',
  'parentLinks',
  'places',
  'sources',
  'media',
  'sameAsLinks',
  'profiles',
] as const satisfies readonly CollectionName[]

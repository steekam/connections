/**
 * Maps a domain TreeState to the two Yjs documents of a tree (data-schema §2.2): the main one,
 * and the details one for what only members with details access may read (`split.ts`). The
 * stored layout is in `layout.ts`.
 *
 * Persons and notes are nested Y.Maps so relatives editing different fields both win; every
 * other record is a plain object, last writer wins. Writes apply only the difference between
 * two states, so a change never reverts what arrived from another device, never drops fields
 * written by a newer app version, and yields a small update.
 */
import {
  decodeTree,
  SCHEMA_VERSION,
  type DecodeProblem,
  type NoteId,
  type TreeCollection,
  type TreeState,
} from '@tawi/domain'
import { Result } from 'effect'
import * as Y from 'yjs'
import { isObject, PLAIN_COLLECTIONS, records, ROOT, same, type Plain } from './layout'
import { emptyParts, splitTree, type Parts } from './split'
import {
  decodePerson,
  encodeNote,
  encodePerson,
  flatStore,
  nestedStore,
  noteText,
  plainStore,
  singleStore,
  writeBody,
  writeCitations,
  type Fields,
  type Store,
} from './stores'

/** The documents of one tree. `details` is absent without details access. */
export type TreeDocs = { readonly main: Y.Doc; readonly details?: Y.Doc }

export type WriteError =
  | { code: 'newer-schema'; version: number }
  /** The change writes exact dates, places or notes of a living or hidden person. */
  | { code: 'needs-details' }

export type WriteOptions = {
  /** Tags the transactions, for Y.UndoManager. */
  origin?: unknown
  /** Decides who is presumed living. Defaults to now. */
  asOf?: Date
}

const ID_LENGTH = 26
/** Records written per transaction, so a large import arrives as updates a server can store. */
const RECORDS_PER_UPDATE = 200

const COLLECTIONS = ['persons', 'notes', ...PLAIN_COLLECTIONS] as const

// --- Writing -----------------------------------------------------------------------------

/** The value to store: `next`'s changed fields laid over what the document holds now. */
const overlay = (stored: unknown, before: unknown, next: unknown): unknown => {
  if (!isObject(stored) || !isObject(before) || !isObject(next)) return next
  const out = new Map(Object.entries(stored))
  for (const key of new Set([...Object.keys(before), ...Object.keys(next)])) {
    if (same(before[key], next[key])) continue
    if (next[key] === undefined) out.delete(key)
    else out.set(key, next[key])
  }
  return Object.fromEntries(out)
}

const encode = (collection: TreeCollection | 'meta', part: object | undefined): Fields => {
  if (!part) return {}
  if (collection === 'persons') return encodePerson(part)
  if (collection === 'notes') return encodeNote(part)
  if (collection === 'meta') return records.meta.enc(part) as Fields
  const { id: _, ...rest } = part as Plain
  return records[collection].enc(rest) as Fields
}

type Patch = { sets: [string, unknown][]; dels: string[] }

/**
 * Writes one record's change into both documents. Each side gets its own difference; a field
 * that is gone from both is removed from both, and a field written to one side is removed from
 * the other, so nothing stale in one document can hide what the other says.
 */
const writeFields = (
  stores: readonly [Store, Store | undefined],
  id: string,
  befores: readonly [Fields, Fields],
  nexts: readonly [Fields, Fields],
): void => {
  const patches: [Patch, Patch] = [
    { sets: [], dels: [] },
    { sets: [], dels: [] },
  ]
  const keys = new Set([...befores, ...nexts].flatMap((fields) => Object.keys(fields)))
  for (const key of keys) {
    const gone = nexts[0][key] === undefined && nexts[1][key] === undefined
    for (const side of [0, 1] as const) {
      const store = stores[side]
      if (!store) continue
      const before = befores[side][key]
      const next = nexts[side][key]
      const other = side === 0 ? 1 : 0
      if (gone) patches[side].dels.push(key)
      else if (!same(before, next)) {
        if (next === undefined) patches[side].dels.push(key)
        else {
          // A record missing from the document is written whole, not as a change.
          const base = store.has(id) ? before : undefined
          patches[side].sets.push([key, overlay(store.get(id, key), base, next)])
          patches[other].dels.push(key)
        }
      }
    }
  }
  for (const side of [0, 1] as const) {
    const { sets, dels } = patches[side]
    if (sets.length > 0 || dels.length > 0) stores[side]?.patch(id, sets, dels)
  }
}

type Side = { store: Store; root: Y.Map<unknown> }

const sideStore = (doc: Y.Doc, collection: TreeCollection, details: boolean): Side => {
  const root = doc.getMap<unknown>(ROOT[collection])
  const store =
    collection === 'persons'
      ? details
        ? flatStore(root)
        : nestedStore(root)
      : collection === 'notes'
        ? nestedStore(root)
        : plainStore(root)
  return { store, root }
}

const citationsOf = (part: object | undefined): readonly unknown[] =>
  (part as { citations?: unknown[] } | undefined)?.citations ?? []

const bodyOf = (part: object | undefined): string | undefined =>
  (part as { body?: string } | undefined)?.body

type Sources = {
  /** What the change was computed from, split the same way as `next`. */
  before: readonly [Parts, Parts]
  next: readonly [Parts, Parts]
  /** Every record before and after, to tell a purge from a move between documents. */
  wholeBefore: TreeState | undefined
  wholeNext: TreeState
}

const writeDocs = (docs: TreeDocs, sources: Sources, origin: unknown): void => {
  const { before, next, wholeBefore, wholeNext } = sources
  const all = [docs.main, ...(docs.details ? [docs.details] : [])]
  const queue: (() => void)[] = []

  for (const collection of COLLECTIONS) {
    const old = (wholeBefore?.[collection] ?? {}) as Record<string, object>
    const now = wholeNext[collection] as Record<string, object>
    const main = sideStore(docs.main, collection, false)
    const details = docs.details && sideStore(docs.details, collection, true)
    const sides = [main, details] as const

    const ids = new Set(Object.keys(old))
    for (const id of Object.keys(now)) ids.add(id)
    for (const id of ids) {
      if (!(id in now)) {
        queue.push(() => {
          main.store.remove(id)
          details?.store.remove(id)
        })
        continue
      }
      const bm = before[0][collection][id]
      const bd = before[1][collection][id]
      const nm = next[0][collection][id]
      const nd = next[1][collection][id]
      if (bm === nm && bd === nd) continue
      queue.push(() => {
        // A record that left the main document leaves it whole: not even its id may stay.
        const moved = nm === undefined && bm !== undefined
        writeFields(
          [main.store, details?.store],
          id,
          [encode(collection, bm), encode(collection, bd)],
          [encode(collection, nm), encode(collection, nd)],
        )
        if (collection === 'persons') {
          const had = [...citationsOf(bm), ...citationsOf(bd)]
          const has = [...citationsOf(nm), ...citationsOf(nd)]
          const gone = had.filter((item) => !has.some((other) => same(item, other)))
          const parts = [
            [bm, nm],
            [bd, nd],
          ] as const
          for (const [index, side] of sides.entries()) {
            if (!side) continue
            const doc = side.root.doc!
            let written = 0
            writeCitations(
              side.store,
              id,
              citationsOf(parts[index]![0]),
              citationsOf(parts[index]![1]),
              gone,
              // Unique per writer and per write: this client's clock only moves forward.
              () =>
                `${doc.clientID.toString(36)}.${Y.getState(doc.store, doc.clientID).toString(36)}.${(written++).toString(36)}`,
            )
          }
        }
        if (collection === 'notes') {
          for (const [side, from, to] of [
            [main, bm, nm],
            [details, bd, nd],
          ] as const) {
            if (!side || !to) continue
            const record = side.root.get(id)
            if (!(record instanceof Y.Map)) continue
            const existing: unknown = record.get('b')
            if (existing instanceof Y.XmlFragment && bodyOf(from) === bodyOf(to)) continue
            const fragment = existing instanceof Y.XmlFragment ? existing : new Y.XmlFragment()
            if (fragment !== existing) record.set('b', fragment)
            writeBody(fragment, bodyOf(to) ?? '')
          }
        }
        if (moved) main.store.remove(id)
        // Notes live wholly on one side: leave no empty shell behind on the other.
        if (collection === 'notes' && nd === undefined) details?.store.remove(id)
      })
    }
  }

  queue.unshift(() => {
    const stores = [
      singleStore(docs.main.getMap(ROOT.meta)),
      docs.details && singleStore(docs.details.getMap(ROOT.meta)),
    ] as const
    writeFields(
      stores,
      '',
      [encode('meta', before[0].meta), encode('meta', before[1].meta)],
      [encode('meta', next[0].meta), encode('meta', next[1].meta)],
    )
  })

  for (let from = 0; from < queue.length; from += RECORDS_PER_UPDATE) {
    const chunk = queue.slice(from, from + RECORDS_PER_UPDATE)
    const run = (): void => chunk.forEach((write) => write())
    // Nested transactions emit one update per document and chunk, and none for an untouched one.
    const nested = all.reduceRight<() => void>(
      (inner, doc) => () => doc.transact(inner, origin),
      run,
    )
    nested()
  }
}

/** The schema version the document was last written with, if any. */
export const schemaVersionOf = (doc: Y.Doc): number | undefined => {
  const version = doc.getMap(ROOT.meta).get('v')
  return typeof version === 'number' ? version : undefined
}

const asParts = (state: TreeState | undefined): Parts => state ?? emptyParts()

/** Whether a newer app wrote this family, so that this one may not know all that it holds. */
export const isNewerThanApp = (docs: TreeDocs): boolean =>
  (schemaVersionOf(docs.main) ?? 0) > SCHEMA_VERSION

/**
 * Whether `next` writes something into the details side that `before` did not already hold.
 * Places, sources and media only follow the records that use them, so they are not checked.
 */
const writesRestricted = (before: TreeState | undefined, restricted: Parts): boolean => {
  const old = asParts(before)
  if (restricted.meta['rootPersonId'] !== undefined) {
    if (restricted.meta['rootPersonId'] !== old.meta['rootPersonId']) return true
  }
  return (['persons', 'unions', 'parentLinks', 'notes', 'sameAsLinks'] as const).some((name) =>
    Object.entries(restricted[name]).some(([id, part]) => {
      const whole = old[name][id] as Plain | undefined
      if (!whole) return true
      return Object.entries(part).some(([key, value]) => {
        if (key === 'nameDates') {
          const names = whole['names'] as Record<string, Plain>
          return Object.entries(value as Record<string, Plain>).some(([nameId, dates]) =>
            Object.entries(dates).some(([k, v]) => !same(names[nameId]?.[k], v)),
          )
        }
        if (key === 'events' || key === 'facts' || key === 'mediaRefs') {
          const entries = (whole[key] ?? {}) as Plain
          return Object.entries(value as Plain).some(([k, v]) => !same(entries[k], v))
        }
        return !same(whole[key], value)
      })
    }),
  )
}

const write = (
  docs: TreeDocs,
  before: TreeState | undefined,
  next: TreeState,
  { origin, asOf = new Date() }: WriteOptions,
): Result.Result<void, WriteError> => {
  const version = schemaVersionOf(docs.main)
  // An older app must not write over a newer document: it goes read-only and asks to update.
  if (version !== undefined && version > SCHEMA_VERSION) {
    return Result.fail({ code: 'newer-schema', version })
  }
  const after = splitTree(next, asOf)
  let sources: Sources
  if (docs.details) {
    const old = before && splitTree(before, asOf)
    sources = {
      before: [old?.main ?? emptyParts(), old?.details ?? emptyParts()],
      next: [after.main, after.details],
      wholeBefore: before,
      wholeNext: next,
    }
  } else {
    // Without details access nothing moves between documents: whole records go to the main one,
    // once it is certain the change adds nothing restricted.
    if (writesRestricted(before, after.details)) return Result.fail({ code: 'needs-details' })
    sources = {
      before: [asParts(before), emptyParts()],
      next: [next, emptyParts()],
      wholeBefore: before,
      wholeNext: next,
    }
  }
  writeDocs(docs, sources, origin)
  return Result.succeed(undefined)
}

/**
 * Applies the difference between `before` and `next` to the documents. `before` is the state the
 * change was computed from.
 */
export const writeTreeChange = (
  docs: TreeDocs,
  before: TreeState,
  next: TreeState,
  options: WriteOptions = {},
): Result.Result<void, WriteError> => write(docs, before, next, options)

/** New documents holding the whole tree. Only for a tree that does not exist yet. */
export const createTreeDocs = (state: TreeState, options: WriteOptions = {}): TreeDocs => {
  const docs = { main: new Y.Doc(), details: new Y.Doc() }
  write(docs, undefined, state, options)
  return docs
}

// --- Reading -----------------------------------------------------------------------------

/** What one document holds, in the domain's field names, without defaults. */
const readParts = (doc: Y.Doc, details: boolean): Parts => {
  const parts = emptyParts()
  parts.meta = records.meta.partial(Object.fromEntries(doc.getMap(ROOT.meta))) as Plain

  const persons = doc.getMap<unknown>(ROOT.persons)
  const addPerson = (id: string, entries: Iterable<readonly [string, unknown]>): void => {
    const person = decodePerson(entries)
    person['id'] = id
    parts.persons[id] = person
  }
  if (details) {
    const grouped = new Map<string, [string, unknown][]>()
    for (const [key, value] of persons) {
      const id = key.slice(0, ID_LENGTH)
      let entries = grouped.get(id)
      if (!entries) grouped.set(id, (entries = []))
      entries.push([key.slice(ID_LENGTH), value])
    }
    for (const [id, entries] of grouped) addPerson(id, entries)
  } else {
    for (const [id, value] of persons) {
      if (value instanceof Y.Map) addPerson(id, value as Y.Map<unknown>)
      else parts.persons[id] = value as object
    }
  }

  for (const [id, value] of doc.getMap<unknown>(ROOT.notes)) {
    if (!(value instanceof Y.Map)) {
      parts.notes[id] = value as object
      continue
    }
    const { b, ...rest } = Object.fromEntries(value as Y.Map<unknown>)
    const note = records.notes.partial(rest) as Plain
    note['id'] = id
    note['body'] = noteText(b)
    parts.notes[id] = note
  }

  for (const name of PLAIN_COLLECTIONS) {
    const out = parts[name]
    for (const [id, value] of doc.getMap<unknown>(ROOT[name])) {
      const record = records[name].partial(value) as Plain
      if (isObject(record) && name !== 'profiles') record['id'] = id
      out[id] = record
    }
  }
  return parts
}

/** A details record that only adds to a main one is ignored when the main one is not there. */
const MARKERS: Partial<Record<TreeCollection, string>> = {
  persons: 'sex',
  unions: 'partnerA',
  parentLinks: 'childId',
  media: 'blobId',
}

const ENTRY_KEYS = ['names', 'events', 'facts', 'mediaRefs', 'people']

const merge = (main: Plain, details: Plain): Plain => {
  const out: Plain = { ...main }
  for (const [key, value] of Object.entries(details)) {
    if (key === 'nameDates') continue
    if (ENTRY_KEYS.includes(key) && isObject(value)) {
      out[key] = { ...(out[key] as Plain | undefined), ...value }
    } else if (key === 'citations' && Array.isArray(out[key])) {
      const own = out[key] as unknown[]
      out[key] = [
        ...own,
        ...(value as unknown[]).filter((item) => !own.some((other) => same(item, other))),
      ]
    } else out[key] = value
  }
  const dates = details['nameDates']
  if (isObject(dates)) {
    const names = { ...(out['names'] as Record<string, Plain> | undefined) }
    for (const [id, value] of Object.entries(dates)) {
      if (names[id]) names[id] = { ...names[id], ...(value as Plain) }
    }
    out['names'] = names
  }
  return out
}

const PERSON_DEFAULTS = (): Plain => ({
  names: {},
  events: {},
  facts: {},
  mediaRefs: {},
  citations: [],
  isPlaceholder: false,
})

const DEFAULTS: Partial<Record<TreeCollection, () => Plain>> = {
  persons: PERSON_DEFAULTS,
  unions: () => ({ citations: [] }),
  parentLinks: () => ({ citations: [], confidence: 'confirmed' }),
  places: () => ({ altNames: [] }),
  sources: () => ({ mediaIds: [] }),
  media: () => ({ people: {} }),
}

/**
 * Reads and validates the tree, laying the details document over the main one. Records that fail
 * their schema are reported and left out of the state but stay in the documents. Run
 * validateTree on the state for "please review" issues.
 */
export const readTree = (docs: TreeDocs): { state: TreeState; problems: DecodeProblem[] } => {
  const main = readParts(docs.main, false)
  const details = docs.details ? readParts(docs.details, true) : emptyParts()
  const merged = emptyParts()
  merged.meta = merge(main.meta, details.meta)
  for (const name of COLLECTIONS) {
    const out = merged[name]
    const marker = MARKERS[name]
    const extra = details[name] as Record<string, Plain>
    for (const [id, record] of Object.entries(main[name] as Record<string, Plain>)) {
      const more = extra[id]
      out[id] = more && isObject(record) ? merge(record, more) : record
    }
    for (const [id, record] of Object.entries(extra)) {
      if (id in out || (marker && !(marker in record))) continue
      out[id] = record
    }
    const defaults = DEFAULTS[name]
    if (!defaults) continue
    for (const record of Object.values(out as Record<string, Plain>)) {
      if (!isObject(record)) continue
      for (const [key, value] of Object.entries(defaults())) record[key] ??= value
    }
  }
  return decodeTree(merged)
}

/**
 * Moves what sits in the wrong document: the records of someone recorded as dead go to the main
 * document, and those of someone now living or hidden leave it. Only for members with details
 * access, after catching up. Members who synced earlier keep what they had.
 */
export const settleDetails = (docs: TreeDocs, options: WriteOptions = {}): void => {
  if (!docs.details) return
  const { state } = readTree(docs)
  const desired = splitTree(state, options.asOf ?? new Date())
  writeDocs(
    docs,
    {
      before: [readParts(docs.main, false), readParts(docs.details, true)],
      next: [desired.main, desired.details],
      wholeBefore: state,
      wholeNext: state,
    },
    options.origin,
  )
}

/** The rich-text body of a note, for an editor that binds to Yjs directly. */
export const noteBody = (docs: TreeDocs, id: NoteId): Y.XmlFragment | undefined => {
  for (const doc of [docs.details, docs.main]) {
    const note: unknown = doc?.getMap(ROOT.notes).get(id)
    const body: unknown = note instanceof Y.Map ? note.get('b') : undefined
    if (body instanceof Y.XmlFragment) return body
  }
  return undefined
}

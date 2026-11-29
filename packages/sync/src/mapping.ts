/**
 * Maps a domain TreeState to the Yjs layout of data-schema §2.2, one Y.Doc per tree.
 *
 * Persons and notes are nested Y.Maps so relatives editing different fields both win; every
 * other record is a plain object, last writer wins. Writes apply only the difference between
 * two states, so a change never reverts what arrived from another device and never drops
 * fields written by a newer app version.
 */
import {
  decodeTree,
  err,
  ok,
  SCHEMA_VERSION,
  type DecodeProblem,
  type NoteId,
  type Result,
  type TreeCollection,
  type TreeState,
} from '@tawi/domain'
import * as Y from 'yjs'

type Plain = Record<string, unknown>

/** Person fields stored as nested Y.Maps, keyed by id or fact name. */
const PERSON_MAPS = ['names', 'events', 'facts', 'mediaRefs'] as const

const PLAIN_COLLECTIONS = [
  'unions',
  'parentLinks',
  'places',
  'sources',
  'media',
  'sameAsLinks',
  'profiles',
] as const satisfies readonly TreeCollection[]

export type WriteError = { code: 'newer-schema'; version: number }

const isObject = (value: unknown): value is Plain =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  !(value instanceof Uint8Array)

const definedKeys = (value: Plain): string[] =>
  Object.keys(value).filter((k) => value[k] !== undefined)

const same = (a: unknown, b: unknown): boolean => {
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

const withoutUndefined = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(withoutUndefined)
  if (!isObject(value)) return value
  return Object.fromEntries(definedKeys(value).map((k) => [k, withoutUndefined(value[k])]))
}

/** The value to store: `next`'s changed fields laid over what the document holds now. */
const overlay = (stored: unknown, before: unknown, next: unknown): unknown => {
  if (!isObject(stored) || !isObject(before) || !isObject(next)) return withoutUndefined(next)
  const out = new Map(Object.entries(stored))
  for (const key of new Set([...Object.keys(before), ...Object.keys(next)])) {
    if (same(before[key], next[key])) continue
    if (next[key] === undefined) out.delete(key)
    else out.set(key, withoutUndefined(next[key]))
  }
  return Object.fromEntries(out)
}

const writeKey = (map: Y.Map<unknown>, key: string, before: unknown, next: unknown): void => {
  if (same(before, next)) return
  if (next === undefined) map.delete(key)
  else map.set(key, overlay(map.get(key), before, next))
}

const writeEntries = (map: Y.Map<unknown>, before: Plain, next: Plain): void => {
  if (before === next) return
  for (const key of new Set([...Object.keys(before), ...Object.keys(next)])) {
    writeKey(map, key, before[key], next[key])
  }
}

const child = <T>(parent: Y.Map<unknown>, key: string, Type: new () => T): T => {
  const existing = parent.get(key)
  if (existing instanceof Type) return existing
  const created = new Type()
  parent.set(key, created)
  return created
}

/** Edits the array in place so that two devices appending citations both keep theirs. */
const writeArray = (
  array: Y.Array<unknown>,
  before: readonly unknown[],
  next: readonly unknown[],
): void => {
  if (same(before, next)) return
  const current = array.toArray()
  if (same(current, before)) {
    let start = 0
    while (start < current.length && start < next.length && same(current[start], next[start]))
      start++
    let end = 0
    while (
      end < current.length - start &&
      end < next.length - start &&
      same(current[current.length - 1 - end], next[next.length - 1 - end])
    ) {
      end++
    }
    array.delete(start, current.length - start - end)
    array.insert(start, next.slice(start, next.length - end).map(withoutUndefined))
    return
  }
  // The document moved on: apply only what this change removed and added.
  for (let i = current.length - 1; i >= 0; i--) {
    const item = current[i]
    if (before.some((b) => same(b, item)) && !next.some((n) => same(n, item))) array.delete(i, 1)
  }
  const added = next.filter(
    (n) => !before.some((b) => same(b, n)) && !current.some((c) => same(c, n)),
  )
  array.push(added.map(withoutUndefined))
}

const writePerson = (persons: Y.Map<unknown>, id: string, before: Plain, next: Plain): void => {
  const isNew = !(persons.get(id) instanceof Y.Map)
  const record = child(persons, id, Y.Map<unknown>)
  const base: Plain = isNew ? {} : before
  for (const key of new Set([...Object.keys(base), ...Object.keys(next)])) {
    if (key === 'id' || key === 'citations' || PERSON_MAPS.some((m) => m === key)) continue
    writeKey(record, key, base[key], next[key])
  }
  for (const key of PERSON_MAPS) {
    const from = base[key]
    const to = next[key]
    writeEntries(
      child(record, key, Y.Map<unknown>),
      isObject(from) ? from : {},
      isObject(to) ? to : {},
    )
  }
  const from = base['citations']
  const to = next['citations']
  writeArray(
    child(record, 'citations', Y.Array<unknown>),
    Array.isArray(from) ? from : [],
    Array.isArray(to) ? to : [],
  )
}

const writeBody = (fragment: Y.XmlFragment, body: string): void => {
  fragment.delete(0, fragment.length)
  fragment.insert(
    0,
    body.split('\\n').map((line) => {
      const paragraph = new Y.XmlElement('paragraph')
      paragraph.insert(0, [new Y.XmlText(line)])
      return paragraph
    }),
  )
}

const plainText = (node: unknown): string => {
  if (node instanceof Y.XmlText) {
    const delta: { insert?: unknown }[] = node.toDelta()
    return delta.map((op) => (typeof op.insert === 'string' ? op.insert : '')).join('')
  }
  if (node instanceof Y.XmlElement || node instanceof Y.XmlFragment) {
    return node.toArray().map(plainText).join('')
  }
  return ''
}

const writeNote = (notes: Y.Map<unknown>, id: string, before: Plain, next: Plain): void => {
  const isNew = !(notes.get(id) instanceof Y.Map)
  const record = child(notes, id, Y.Map<unknown>)
  const base: Plain = isNew ? {} : before
  for (const key of ['about', 'author', 'createdAt']) writeKey(record, key, base[key], next[key])
  const body = next['body']
  if (typeof body === 'string' && body !== base['body']) {
    writeBody(child(record, 'body', Y.XmlFragment), body)
  }
}

/** Writes each changed record; a record missing from `next` is purged. */
const writeRecords = (
  map: Y.Map<unknown>,
  before: Readonly<Record<string, object>>,
  next: Readonly<Record<string, object>>,
  write: (map: Y.Map<unknown>, id: string, before: Plain, next: Plain) => void,
): void => {
  if (before === next) return
  for (const id of Object.keys(before)) if (!(id in next)) map.delete(id)
  for (const [id, record] of Object.entries(next)) {
    const old = before[id]
    if (old !== record) write(map, id, { ...old }, { ...record })
  }
}

const writePlain = (map: Y.Map<unknown>, id: string, before: Plain, next: Plain): void =>
  writeKey(map, id, Object.keys(before).length > 0 ? before : undefined, next)

/** The schema version the document was last written with, if any. */
export const schemaVersionOf = (doc: Y.Doc): number | undefined => {
  const version = doc.getMap('meta').get('schemaVersion')
  return typeof version === 'number' ? version : undefined
}

const write = (
  doc: Y.Doc,
  before: TreeState | undefined,
  next: TreeState,
  origin: unknown,
): Result<void, WriteError> => {
  const version = schemaVersionOf(doc)
  // An older app must not write over a newer document: it goes read-only and asks to update.
  if (version !== undefined && version > SCHEMA_VERSION) {
    return err({ code: 'newer-schema', version })
  }
  doc.transact(() => {
    writeEntries(doc.getMap('meta'), { ...before?.meta }, { ...next.meta })
    writeRecords(doc.getMap('persons'), before?.persons ?? {}, next.persons, writePerson)
    writeRecords(doc.getMap('notes'), before?.notes ?? {}, next.notes, writeNote)
    for (const name of PLAIN_COLLECTIONS) {
      writeRecords(doc.getMap(name), before?.[name] ?? {}, next[name], writePlain)
    }
  }, origin)
  return ok(undefined)
}

/**
 * Applies the difference between `before` and `next` to the document in one transaction.
 * `before` is the state the change was computed from; `origin` tags it for Y.UndoManager.
 */
export const writeTreeChange = (
  doc: Y.Doc,
  before: TreeState,
  next: TreeState,
  origin?: unknown,
): Result<void, WriteError> => write(doc, before, next, origin)

/** A new document holding the whole tree. Only for a tree that does not exist yet. */
export const createTreeDoc = (state: TreeState): Y.Doc => {
  const doc = new Y.Doc()
  write(doc, undefined, state, undefined)
  return doc
}

const records = (doc: Y.Doc, name: string, read: (value: unknown, id: string) => unknown): Plain =>
  Object.fromEntries([...doc.getMap(name).entries()].map(([id, value]) => [id, read(value, id)]))

const readPerson = (value: unknown, id: string): unknown =>
  value instanceof Y.Map
    ? { names: {}, events: {}, facts: {}, mediaRefs: {}, citations: [], ...value.toJSON(), id }
    : value

const readNote = (value: unknown, id: string): unknown => {
  if (!(value instanceof Y.Map)) return value
  const body: unknown = value.get('body')
  return {
    about: value.get('about'),
    author: value.get('author'),
    createdAt: value.get('createdAt'),
    body: body instanceof Y.XmlFragment ? body.toArray().map(plainText).join('\\n') : '',
    id,
  }
}

/**
 * Reads and validates the document. Records that fail their schema are reported and left out of
 * the state but stay in the document. Run validateTree on the state for "please review" issues.
 */
export const readTree = (doc: Y.Doc): { state: TreeState; problems: DecodeProblem[] } =>
  decodeTree({
    meta: doc.getMap('meta').toJSON(),
    persons: records(doc, 'persons', readPerson),
    notes: records(doc, 'notes', readNote),
    ...Object.fromEntries(
      PLAIN_COLLECTIONS.map((name) => [name, records(doc, name, (value) => value)]),
    ),
  })

/** The rich-text body of a note, for an editor that binds to Yjs directly. */
export const noteBody = (doc: Y.Doc, id: NoteId): Y.XmlFragment | undefined => {
  const note: unknown = doc.getMap('notes').get(id)
  if (!(note instanceof Y.Map)) return undefined
  const body: unknown = note.get('body')
  return body instanceof Y.XmlFragment ? body : undefined
}

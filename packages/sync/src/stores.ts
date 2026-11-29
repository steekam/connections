/**
 * The three ways a record sits in a Yjs document, behind one interface, and the encoding of one
 * record into the fields those stores hold.
 */
import * as Y from 'yjs'
import {
  citation,
  isObject,
  lifeEvent,
  mediaRef,
  nameDates,
  personName,
  personScalar,
  records,
  same,
  withoutUndefined,
  type Plain,
} from './layout'

/** Every record id is 26 characters (`IdString` in @tawi/domain). */
const ID_LENGTH = 26

export type Fields = Record<string, unknown>

export type Store = {
  has: (id: string) => boolean
  get: (id: string, key: string) => unknown
  keys: (id: string) => string[]
  patch: (
    id: string,
    sets: readonly (readonly [string, unknown])[],
    dels: readonly string[],
  ) => void
  remove: (id: string) => void
}

/** One Y.Map per record, so that edits to different fields both survive. */
export const nestedStore = (root: Y.Map<unknown>): Store => {
  const record = (id: string): Y.Map<unknown> | undefined => {
    const value = root.get(id)
    return value instanceof Y.Map ? value : undefined
  }
  return {
    has: (id) => record(id) !== undefined,
    get: (id, key) => record(id)?.get(key),
    keys: (id) => [...(record(id)?.keys() ?? [])],
    patch: (id, sets, dels) => {
      let map = record(id)
      if (!map) {
        if (sets.length === 0) return
        map = new Y.Map()
        root.set(id, map)
      }
      for (const key of dels) if (map.has(key)) map.delete(key)
      for (const [key, value] of sets) map.set(key, value)
    },
    remove: (id) => {
      if (root.has(id)) root.delete(id)
    },
  }
}

/** One record is the root map itself. */
export const singleStore = (map: Y.Map<unknown>): Store => ({
  has: () => map.size > 0,
  get: (_, key) => map.get(key),
  keys: () => [...map.keys()],
  patch: (_, sets, dels) => {
    for (const key of dels) if (map.has(key)) map.delete(key)
    for (const [key, value] of sets) map.set(key, value)
  },
  remove: () => map.clear(),
})

/**
 * The persons of the details document: `<id><field>` keys in one map. A person gets restricted
 * fields long after they are created, and two devices creating a nested map at once would lose
 * one device's fields.
 */
export const flatStore = (root: Y.Map<unknown>): Store => {
  let index: Map<string, Set<string>> | undefined
  const keysOf = (id: string): Set<string> => {
    if (!index) {
      index = new Map()
      for (const key of root.keys()) {
        const owner = key.slice(0, ID_LENGTH)
        const set = index.get(owner)
        if (set) set.add(key.slice(ID_LENGTH))
        else index.set(owner, new Set([key.slice(ID_LENGTH)]))
      }
    }
    let set = index.get(id)
    if (!set) index.set(id, (set = new Set()))
    return set
  }
  return {
    has: (id) => keysOf(id).size > 0,
    get: (id, key) => root.get(id + key),
    keys: (id) => [...keysOf(id)],
    patch: (id, sets, dels) => {
      for (const key of dels) {
        if (!root.has(id + key)) continue
        root.delete(id + key)
        index?.get(id)?.delete(key)
      }
      for (const [key, value] of sets) {
        root.set(id + key, value)
        index?.get(id)?.add(key)
      }
    },
    remove: (id) => {
      for (const key of [...keysOf(id)]) root.delete(id + key)
      index?.delete(id)
    },
  }
}

/** One plain object per record: two devices editing the same record, last writer wins. */
export const plainStore = (root: Y.Map<unknown>): Store => {
  const record = (id: string): Plain => {
    const value = root.get(id)
    return isObject(value) ? value : {}
  }
  return {
    has: (id) => root.has(id),
    get: (id, key) => record(id)[key],
    keys: (id) => Object.keys(record(id)),
    patch: (id, sets, dels) => {
      const next = new Map(Object.entries(record(id)))
      let changed = false
      for (const key of dels) changed = next.delete(key) || changed
      for (const [key, value] of sets) next.set(key, value)
      if (!changed && sets.length === 0) return
      if (next.size === 0) root.delete(id)
      else root.set(id, Object.fromEntries(next))
    },
    remove: (id) => {
      if (root.has(id)) root.delete(id)
    },
  }
}

// --- Persons: one field per name, event, fact and photo -------------------------------------

const ENTRY_MAPS = {
  names: ['n.', personName],
  events: ['e.', lifeEvent],
  facts: ['f.', undefined],
  mediaRefs: ['m.', mediaRef],
  nameDates: ['d.', nameDates],
} as const

export const CITATION_PREFIX = 'q.'

/** Everything but the citations, which have their own rules. */
export const encodePerson = (person: object): Fields => {
  const scalars: Plain = {}
  const fields: Fields = {}
  for (const [name, value] of Object.entries(person)) {
    if (name === 'id' || name === 'citations' || value === undefined) continue
    if (!Object.hasOwn(ENTRY_MAPS, name)) {
      scalars[name] = value
      continue
    }
    const [prefix, codec] = ENTRY_MAPS[name as keyof typeof ENTRY_MAPS]
    for (const [key, entry] of Object.entries(value as Plain)) {
      if (entry !== undefined) {
        fields[prefix + key] = codec ? codec.enc(entry) : withoutUndefined(entry)
      }
    }
  }
  return Object.assign(fields, personScalar.enc(scalars) as Fields)
}

/** The long form of what one document holds about a person: only the fields it has. */
export const decodePerson = (entries: Iterable<readonly [string, unknown]>): Plain => {
  const scalars: Plain = {}
  const maps: Record<string, Plain> = {}
  const cited: [number, string, unknown][] = []
  for (const [key, value] of entries) {
    if (key[1] !== '.') {
      scalars[key] = value
      continue
    }
    if (key.startsWith(CITATION_PREFIX) && Array.isArray(value)) {
      cited.push([Number(value[0]), key, value[1]])
      continue
    }
    const found = Object.entries(ENTRY_MAPS).find(([, [prefix]]) => key.startsWith(prefix))
    if (!found) {
      scalars[key] = value
      continue
    }
    const [name, [prefix, codec]] = found
    const map = (maps[name] ??= {})
    map[key.slice(prefix.length)] = codec ? codec.partial(value) : value
  }
  const out = personScalar.partial(scalars) as Plain
  Object.assign(out, maps)
  if (cited.length > 0) {
    cited.sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1]))
    out['citations'] = cited.map(([, , item]) => citation.partial(item))
  }
  return out
}

const countsOf = (list: readonly unknown[], item: unknown): number =>
  list.filter((other) => same(other, item)).length

/**
 * Applies what this change did to a person's citations: removed ones go, added ones are appended
 * under their own keys, so two devices adding at once both keep theirs.
 */
export const writeCitations = (
  store: Store,
  id: string,
  before: readonly unknown[],
  next: readonly unknown[],
  /** Citations the person no longer has anywhere: dropped from this document too. */
  gone: readonly unknown[],
  uniqueKey: () => string,
): void => {
  if (same(before, next) && gone.length === 0) return
  const stored = store
    .keys(id)
    .filter((key) => key.startsWith(CITATION_PREFIX))
    .map((key) => {
      const value = store.get(id, key) as [number, unknown]
      return { key, order: value[0], item: citation.partial(value[1]) }
    })
    .sort((a, b) => a.order - b.order || a.key.localeCompare(b.key))

  const used = new Set<(typeof stored)[number]>()
  const matched = next.map((item) => {
    const found = stored.find((entry) => !used.has(entry) && same(entry.item, item))
    if (found) used.add(found)
    return found
  })
  const dels = stored
    .filter(
      (entry) =>
        !used.has(entry) &&
        (countsOf(before, entry.item) > countsOf(next, entry.item) ||
          countsOf(gone, entry.item) > 0),
    )
    .map((entry) => entry.key)
  const sets: [string, unknown][] = []
  let last = -1
  for (const [index, item] of next.entries()) {
    const entry = matched[index]
    // Not stored although `before` had it: another device removed it, so leave it removed.
    if (!entry && countsOf(before, item) >= countsOf(next, item)) continue
    const order = entry && entry.order > last ? entry.order : last + 1
    if (!entry) sets.push([CITATION_PREFIX + uniqueKey(), [order, citation.enc(item)]])
    else if (order !== entry.order) sets.push([entry.key, [order, citation.enc(item)]])
    last = order
  }
  if (dels.length > 0 || sets.length > 0) store.patch(id, sets, dels)
}

// --- Notes --------------------------------------------------------------------------------

export const encodeNote = (note: object): Fields => {
  const { id: _, body: __, ...rest } = note as Plain
  return records.notes.enc(rest) as Fields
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

export const noteText = (body: unknown): string =>
  body instanceof Y.XmlFragment ? body.toArray().map(plainText).join('\n') : ''

const isHighSurrogate = (code: number): boolean => code >= 0xd800 && code <= 0xdbff

/** How much of the start and of the end two sequences share, without overlapping. */
const shared = <T>(a: ArrayLike<T>, b: ArrayLike<T>): [number, number] => {
  const limit = Math.min(a.length, b.length)
  let start = 0
  while (start < limit && a[start] === b[start]) start++
  let end = 0
  while (end < limit - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++
  return [start, end]
}

const editText = (text: Y.XmlText, from: string, to: string): void => {
  let [start, end] = shared(from, to)
  // Never cut a surrogate pair in half.
  if (start > 0 && isHighSurrogate(from.charCodeAt(start - 1))) start--
  if (end > 0 && isHighSurrogate(from.charCodeAt(from.length - end - 1))) end--
  if (from.length - start - end > 0) text.delete(start, from.length - start - end)
  const added = to.slice(start, to.length - end)
  if (added) text.insert(start, added)
}

const paragraph = (line: string): Y.XmlElement => {
  const element = new Y.XmlElement('paragraph')
  element.insert(0, [new Y.XmlText(line)])
  return element
}

/** Changes only the paragraphs, and inside one paragraph only the letters, that differ. */
export const writeBody = (fragment: Y.XmlFragment, body: string): void => {
  const current = fragment.toArray().map(plainText)
  const next = body.split('\n')
  const [start, end] = shared(current, next)
  const removed = current.length - start - end
  const added = next.slice(start, next.length - end)
  if (removed === 1 && added.length === 1) {
    const element = fragment.get(start)
    const text = element instanceof Y.XmlElement ? element.get(0) : undefined
    if (text instanceof Y.XmlText) {
      editText(text, current[start]!, added[0]!)
      return
    }
  }
  if (removed > 0) fragment.delete(start, removed)
  if (added.length > 0) fragment.insert(start, added.map(paragraph))
}

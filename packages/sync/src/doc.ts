/** Opening, saving and merging tree documents, so that callers never import Yjs. */
import * as Y from 'yjs'
import type { TreeDocs } from './mapping'

export type TreeDoc = Y.Doc

/** The two documents of a tree, named as their envelope kinds are (`details-…`). */
export type DocName = 'main' | 'details'

/** The whole document as one update, ready to store. */
export const encodeDoc = (doc: TreeDoc): Uint8Array => Y.encodeStateAsUpdate(doc)

/** Merges a stored or received update. Applying the same one twice changes nothing. */
export const mergeIntoDoc = (doc: TreeDoc, update: Uint8Array): void => {
  Y.applyUpdate(doc, update)
}

export const openDoc = (update: Uint8Array): TreeDoc => {
  const doc = new Y.Doc()
  mergeIntoDoc(doc, update)
  return doc
}

/** Many stored updates as one, with deleted content dropped. */
export const compactUpdates = (updates: readonly Uint8Array[]): Uint8Array => {
  const doc = new Y.Doc()
  doc.transact(() => updates.forEach((update) => mergeIntoDoc(doc, update)))
  return encodeDoc(doc)
}

/** Documents rebuilt from stored updates, each with a fresh client id for this session. */
export const openTreeDocs = (stored: {
  main: readonly Uint8Array[]
  /** Absent without details access. */
  details?: readonly Uint8Array[]
}): TreeDocs => {
  const open = (updates: readonly Uint8Array[]): Y.Doc => {
    const doc = new Y.Doc()
    doc.transact(() => updates.forEach((update) => mergeIntoDoc(doc, update)))
    return doc
  }
  return {
    main: open(stored.main),
    ...(stored.details ? { details: open(stored.details) } : {}),
  }
}

/**
 * Calls back with every update this device makes, and never with one that arrived or was loaded.
 * These small updates are what gets stored and, sealed, what gets sent.
 */
export const onLocalUpdate = (
  docs: TreeDocs,
  listener: (name: DocName, update: Uint8Array, doc: TreeDoc) => void,
): (() => void) => {
  const stops = (['main', 'details'] as const).flatMap((name) => {
    const doc = docs[name]
    if (!doc) return []
    const handler = (update: Uint8Array, _: unknown, __: Y.Doc, transaction: Y.Transaction) => {
      if (transaction.local) listener(name, update, doc)
    }
    doc.on('update', handler)
    return [() => doc.off('update', handler)]
  })
  return () => stops.forEach((stop) => stop())
}

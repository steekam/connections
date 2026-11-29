/** Opening, saving and merging tree documents, so that callers never import Yjs. */
import * as Y from 'yjs'

export type TreeDoc = Y.Doc

/** The whole document as one update, ready to seal and store. */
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

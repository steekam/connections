// Photos and documents: one random key per blob, secretstream chunks, Padmé padding, bound to
// the tree and blob ids that name the R2 object (data-schema §2.9).
import { Reader, Writer, concat } from './codec'
import { Format, readPrefix, writePrefix } from './formats'
import { type BlobKey, blobKeyBytes } from './tree-keys'
import { decryptStream, encryptStream } from './stream'

function blobAd(treeId: string, blobId: string): Uint8Array {
  return writePrefix(new Writer(), Format.blob).id(treeId, 'treeId').id(blobId, 'blobId').finish()
}

export interface BlobContext {
  treeId: string
  blobId: string
}

export function encryptBlob(key: BlobKey, data: Uint8Array, context: BlobContext): Uint8Array {
  const prefix = writePrefix(new Writer(), Format.blob).finish()
  const ad = blobAd(context.treeId, context.blobId)
  return concat(prefix, encryptStream(blobKeyBytes(key), data, ad, prefix.length))
}

export function decryptBlob(key: BlobKey, encrypted: Uint8Array, context: BlobContext): Uint8Array {
  const reader = new Reader(encrypted)
  readPrefix(reader, Format.blob)
  const ad = blobAd(context.treeId, context.blobId)
  return decryptStream(blobKeyBytes(key), reader.rest(), ad)
}

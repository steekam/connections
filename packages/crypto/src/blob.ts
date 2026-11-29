// Photos and documents: one random key per blob, secretstream chunks, Padmé padding, bound to
// the tree and blob ids that name the R2 object (data-schema §2.9).
//
// Every member can derive a blob key from the tree key, so decryption alone does not say who made a
// blob. The hash of the encrypted bytes does: the editor stores it in the MediaAsset record, which
// travels in signed envelopes, and a reader checks it before decrypting.
import { Reader, Writer, assertBytes, concat } from './codec'
import { fail } from './errors'
import { Format, label, readPrefix, writePrefix } from './formats'
import { equalBytes, hash } from './primitives'
import { type BlobKey, blobKeyBytes } from './tree-keys'
import { decryptStream, encryptStream } from './stream'

export const BLOB_HASH_BYTES = 32

function blobAd(treeId: string, blobId: string): Uint8Array {
  return writePrefix(new Writer(), Format.blob).id(treeId, 'treeId').id(blobId, 'blobId').finish()
}

export interface BlobContext {
  treeId: string
  blobId: string
}

export interface EncryptedBlob {
  // Uploaded to R2.
  encrypted: Uint8Array
  // Stored in the MediaAsset record (`blobHash`, and the same for a thumbnail).
  hash: Uint8Array
}

export function blobHash(encrypted: Uint8Array): Uint8Array {
  return hash(BLOB_HASH_BYTES, concat(label('blob-hash'), encrypted))
}

export function encryptBlob(key: BlobKey, data: Uint8Array, context: BlobContext): EncryptedBlob {
  const prefix = writePrefix(new Writer(), Format.blob).finish()
  const ad = blobAd(context.treeId, context.blobId)
  const encrypted = concat(prefix, encryptStream(blobKeyBytes(key), data, ad, prefix.length))
  return { encrypted, hash: blobHash(encrypted) }
}

export function decryptBlob(
  key: BlobKey,
  encrypted: Uint8Array,
  context: BlobContext & { hash: Uint8Array },
): Uint8Array {
  assertBytes(context.hash, BLOB_HASH_BYTES, 'hash')
  const reader = new Reader(encrypted)
  readPrefix(reader, Format.blob)
  if (!equalBytes(blobHash(encrypted), context.hash)) fail('wrong-context', 'blob hash')
  const ad = blobAd(context.treeId, context.blobId)
  return decryptStream(blobKeyBytes(key), reader.rest(), ad)
}

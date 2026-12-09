// What a keeper's phone must remember about a form link to use its answers: the secret key that
// opens them and the person they are about. It is stored beside the link in the server's drop box,
// sealed under the vault key, so another phone of the same account can collect. It is not part of
// the account vault, whose decoder refuses fields it does not know.
import { Reader, Writer, concat, fromBase64Url, toBase64Url } from './codec'
import { fail } from './errors'
import { Format, readPrefix, writePrefix } from './formats'
import { reveal } from './handles'
import { KEY_BYTES, NONCE_BYTES, aeadDecrypt, aeadEncrypt } from './primitives'
import type { VaultKey } from './umk'

export interface FormLinkRecordFields {
  // As returned by createFormLink.
  secret: string
  treeId: string
  // The person the link asks about.
  anchorId: string
}

export function sealFormLinkRecord(
  key: VaultKey,
  linkId: string,
  { secret, treeId, anchorId }: FormLinkRecordFields,
): Uint8Array {
  const header = writePrefix(new Writer(), Format.formLinkRecord)
    .id(key.accountId, 'account id')
    .id(linkId, 'link id')
    .finish()
  const body = new Writer()
    .fixed(fromBase64Url(secret), KEY_BYTES)
    .id(treeId, 'tree id')
    .id(anchorId, 'person id')
    .finish()
  const { nonce, ciphertext } = aeadEncrypt(reveal(key), body, header)
  return concat(header, nonce, ciphertext)
}

export function openFormLinkRecord(
  key: VaultKey,
  linkId: string,
  sealed: Uint8Array,
): FormLinkRecordFields {
  const reader = new Reader(sealed)
  readPrefix(reader, Format.formLinkRecord)
  if (reader.id() !== key.accountId) fail('wrong-context', 'account')
  if (reader.id() !== linkId) fail('wrong-context', 'link')
  const header = sealed.slice(0, reader.position)
  const nonce = reader.fixed(NONCE_BYTES)
  const body = new Reader(aeadDecrypt(reveal(key), nonce, reader.rest(), header))
  const secret = toBase64Url(body.fixed(KEY_BYTES))
  const treeId = body.id()
  const anchorId = body.id()
  body.end()
  return { secret, treeId, anchorId }
}

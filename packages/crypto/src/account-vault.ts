// The account vault the server holds for a person (crypto-design §6.1, §12): the newest membership
// log head this account has verified for each of its trees, sealed under the vault key. A phone
// signed in by password, passkey or recovery page has no old phone to hand it a head, so it takes
// one from here and refuses any log that does not hold it. The server stores one sealed record and
// a version number; it cannot read or forge the record, and it can only hand back an older one.
import { Reader, Writer, concat } from './codec'
import { fail } from './errors'
import { Format, readPrefix, writePrefix } from './formats'
import type { LogHead } from './log-state'
import type { LogAnchor } from './membership'
import { padToBucket, unpadBucket } from './padding'
import { NONCE_BYTES, aeadDecrypt, aeadEncrypt, equalBytes } from './primitives'
import { reveal } from './handles'
import type { VaultKey } from './umk'

export const MAX_VAULT_TREES = 64

export interface AccountVault {
  // Sorted by tree id, so one vault always seals to the same plaintext.
  trees: { treeId: string; head: LogHead; me?: string }[]
  // The tree the person had open, so a phone that brings back several opens the same one.
  open?: string
}

export const emptyAccountVault = (): AccountVault => ({ trees: [] })

const copyHead = ({ seq, hash }: LogHead): LogHead => ({ seq, hash: new Uint8Array(hash) })

// Heads only move forward. The same position with another hash is a fork: two logs that both claim
// to be this tree's, and the reader cannot tell which one is real.
function newest(known: LogHead | undefined, offered: LogHead): LogHead {
  if (known === undefined || offered.seq > known.seq) return copyHead(offered)
  if (offered.seq === known.seq && !equalBytes(offered.hash, known.hash)) {
    fail('fork', 'two different log heads at the same position')
  }
  return copyHead(known)
}

function assertTreeId(treeId: string): void {
  if (!/^[0-9A-Za-z_-]{1,64}$/.test(treeId)) fail('invalid-argument', 'tree id')
}

// The vault with one tree's head advanced. A head behind the one already kept changes nothing.
export function withTreeHead(vault: AccountVault, treeId: string, head: LogHead): AccountVault {
  assertTreeId(treeId)
  const others = vault.trees.filter((tree) => tree.treeId !== treeId)
  const kept = vault.trees.find((tree) => tree.treeId === treeId)?.head
  const me = vault.trees.find((tree) => tree.treeId === treeId)?.me
  const trees = [...others, { treeId, head: newest(kept, head), ...(me ? { me } : {}) }].sort(
    (a, b) => (a.treeId < b.treeId ? -1 : 1),
  )
  if (trees.length > MAX_VAULT_TREES) fail('invalid-argument', 'too many trees')
  return { ...vault, trees }
}

// Which person of the tree is the one holding the account, so a phone that brings the tree back
// can show "you" again. Only for a tree the vault already holds.
export function withTreeMe(vault: AccountVault, treeId: string, personId: string): AccountVault {
  return {
    ...vault,
    trees: vault.trees.map((tree) => (tree.treeId === treeId ? { ...tree, me: personId } : tree)),
  }
}

export function withOpenTree(vault: AccountVault, treeId: string | undefined): AccountVault {
  const { open: _dropped, ...rest } = vault
  return treeId === undefined ? rest : { ...rest, open: treeId }
}

// What one phone and another know, joined. `preferred` wins where it names a tree to open.
export function mergeAccountVaults(preferred: AccountVault, other: AccountVault): AccountVault {
  let merged = other
  for (const { treeId, head, me } of preferred.trees) {
    merged = withTreeHead(merged, treeId, head)
    if (me) merged = withTreeMe(merged, treeId, me)
  }
  return withOpenTree(merged, preferred.open ?? other.open)
}

export function sameAccountVault(a: AccountVault, b: AccountVault): boolean {
  return (
    a.open === b.open &&
    a.trees.length === b.trees.length &&
    a.trees.every(
      (tree, i) =>
        tree.treeId === b.trees[i]!.treeId &&
        tree.me === b.trees[i]!.me &&
        tree.head.seq === b.trees[i]!.head.seq &&
        equalBytes(tree.head.hash, b.trees[i]!.head.hash),
    )
  )
}

// The anchor a phone uses for a tree it read before, or one it created: the log must hold the
// head. `created` says entry 0 must be the reader's own, which a head alone does not prove.
export function vaultAnchor(
  vault: AccountVault,
  treeId: string,
  created: boolean,
): LogAnchor | undefined {
  const head = vault.trees.find((tree) => tree.treeId === treeId)?.head
  if (created)
    return head ? { type: 'created-by-me', head: copyHead(head) } : { type: 'created-by-me' }
  return head ? { type: 'known', head: copyHead(head) } : undefined
}

const HEAD_HASH_BYTES = 32

function header(accountId: string, version: number): Uint8Array {
  return writePrefix(new Writer(), Format.accountVault)
    .id(accountId, 'account id')
    .u32(version)
    .finish()
}

function encode(vault: AccountVault): Uint8Array {
  const writer = new Writer().u16(vault.trees.length)
  for (const { treeId, head, me } of vault.trees) {
    writer.id(treeId, 'tree id').u32(head.seq).fixed(head.hash, HEAD_HASH_BYTES)
    if (me === undefined) writer.u8(0)
    else writer.u8(1).id(me, 'person id')
  }
  if (vault.open === undefined) writer.u8(0)
  else writer.u8(1).id(vault.open, 'tree id')
  return writer.finish()
}

function decode(bytes: Uint8Array): AccountVault {
  const reader = new Reader(bytes)
  const count = reader.u16()
  if (count > MAX_VAULT_TREES) fail('malformed', 'too many trees')
  const trees: AccountVault['trees'] = []
  for (let i = 0; i < count; i++) {
    const treeId = reader.id()
    const seq = reader.u32()
    const hash = reader.fixed(HEAD_HASH_BYTES)
    const hasMe = reader.u8()
    if (hasMe > 1) fail('malformed', 'bad flag')
    trees.push({ treeId, head: { seq, hash }, ...(hasMe === 1 ? { me: reader.id() } : {}) })
  }
  const flag = reader.u8()
  const open = flag === 1 ? reader.id() : undefined
  if (flag > 1) fail('malformed', 'bad flag')
  // The padding that follows is checked by unpadBucket, so nothing may remain here.
  reader.end()
  return open === undefined ? { trees } : { trees, open }
}

// `version` is the number the server holds after this write; it is bound to the ciphertext so the
// server cannot present one record under another number.
export function sealAccountVault(key: VaultKey, version: number, vault: AccountVault): Uint8Array {
  const head = header(key.accountId, version)
  const { nonce, ciphertext } = aeadEncrypt(reveal(key), padToBucket(encode(vault)), head)
  return concat(head, nonce, ciphertext)
}

export function openAccountVault(
  key: VaultKey,
  sealed: Uint8Array,
): { version: number; vault: AccountVault } {
  const reader = new Reader(sealed)
  readPrefix(reader, Format.accountVault)
  if (reader.id() !== key.accountId) fail('wrong-context', 'account')
  const version = reader.u32()
  const head = sealed.slice(0, reader.position)
  const nonce = reader.fixed(NONCE_BYTES)
  const plain = unpadBucket(aeadDecrypt(reveal(key), nonce, reader.rest(), head))
  return { version, vault: decode(plain) }
}

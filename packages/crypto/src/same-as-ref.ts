// The remote person of a same-person link, sealed so that only members who can also read the
// other tree learn which tree and person it is (crypto-design §8, step 2).
import { fail } from './errors'
import { aeadDecrypt, aeadEncrypt, NONCE_BYTES } from './primitives'
import { treeSubkey, type TreeKeyring } from './tree-keys'

export interface RemoteRef {
  treeId: string
  personId: string
}

/** The reference subkey of each epoch of one tree: all a member needs to open its refs. */
export type RefKeys = ReadonlyMap<number, Uint8Array>

const AD_PREFIX = 'sameas-v1'
const EPOCH_BYTES = 4

const adFor = (localTreeId: string): Uint8Array => new TextEncoder().encode(AD_PREFIX + localTreeId)

export function refKeysOf(keyring: TreeKeyring): RefKeys {
  return new Map(keyring.epochs.map((epoch) => [epoch, treeSubkey(keyring.require(epoch), 'ref')]))
}

/** `epoch ‖ nonce ‖ AEAD(K_ref(TK_Y, epoch), {treeId_Y, personId_Y}, ad = "sameas-v1" ‖ treeId_X)`. */
export function sealRemoteRef(
  keyringOfRemoteTree: TreeKeyring,
  remote: RemoteRef,
  localTreeId: string,
): Uint8Array {
  const { current } = keyringOfRemoteTree
  const { nonce, ciphertext } = aeadEncrypt(
    treeSubkey(current, 'ref'),
    new TextEncoder().encode(JSON.stringify(remote)),
    adFor(localTreeId),
  )
  const out = new Uint8Array(EPOCH_BYTES + nonce.length + ciphertext.length)
  new DataView(out.buffer).setUint32(0, current.epoch)
  out.set(nonce, EPOCH_BYTES)
  out.set(ciphertext, EPOCH_BYTES + nonce.length)
  return out
}

/** Undefined when the keys are not those of the tree the ref points to. */
export function openRemoteRef(
  keys: RefKeys,
  sealed: Uint8Array,
  localTreeId: string,
): RemoteRef | undefined {
  if (sealed.length < EPOCH_BYTES + NONCE_BYTES) return fail('malformed')
  const epoch = new DataView(sealed.buffer, sealed.byteOffset).getUint32(0)
  const key = keys.get(epoch)
  if (!key) return undefined
  try {
    const nonce = sealed.slice(EPOCH_BYTES, EPOCH_BYTES + NONCE_BYTES)
    const plain = aeadDecrypt(
      key,
      nonce,
      sealed.slice(EPOCH_BYTES + NONCE_BYTES),
      adFor(localTreeId),
    )
    return JSON.parse(new TextDecoder().decode(plain)) as RemoteRef
  } catch {
    return undefined
  }
}

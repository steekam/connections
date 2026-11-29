// Opaque handles for secret keys. Secret bytes live in a module-private WeakMap, so code outside
// this package can hold, pass and dispose a key but never read it. Handles print without secrets.
import { fail } from './errors'
import { zero } from './primitives'

const secrets = new WeakMap<SecretHandle, Uint8Array[]>()

// Proof of being inside the package. Never exported from an entry point.
export const INTERNAL: unique symbol = Symbol('tawi-crypto-internal')

export abstract class SecretHandle {
  abstract readonly kind: string

  constructor(token: typeof INTERNAL, parts: Uint8Array[]) {
    if (token !== INTERNAL) fail('invalid-argument', 'handles are created by @tawi/crypto only')
    secrets.set(this, parts)
  }

  get disposed(): boolean {
    return !secrets.has(this)
  }

  // Overwrites the secret bytes with zeros (best effort in JS) and makes the handle unusable.
  dispose(): void {
    const parts = secrets.get(this)
    if (parts === undefined) return
    zero(...parts)
    secrets.delete(this)
  }
}

export function reveal(handle: SecretHandle, index = 0): Uint8Array {
  const parts = secrets.get(handle)
  if (parts === undefined) return fail('disposed')
  const part = parts[index]
  if (part === undefined) return fail('invalid-argument', 'no such secret part')
  return part
}

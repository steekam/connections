// Every Tawi QR code starts with a prefix that names its purpose. Each parser accepts only its own
// prefix. A device-link code gets its own error everywhere else, so a scanner can warn: a person
// who scans one in the wrong place is probably being tricked into giving away their account.
import { fail } from './errors'

export const RECOVERY_QR_PREFIX = 'TAWI-RK1:'
export const DEVICE_LINK_QR_PREFIX = 'TAWI-DL1:'
export const IDENTITY_QR_PREFIX = 'TAWI-ID1:'
export const IDENTITY_CHECK_PREFIX = 'TAWI-FP1:'

export type QrTextKind = 'recovery-kit' | 'device-link' | 'identity' | 'identity-check' | 'unknown'

const KINDS: readonly [string, QrTextKind][] = [
  [RECOVERY_QR_PREFIX, 'recovery-kit'],
  [DEVICE_LINK_QR_PREFIX, 'device-link'],
  [IDENTITY_QR_PREFIX, 'identity'],
  [IDENTITY_CHECK_PREFIX, 'identity-check'],
]

export function qrTextKind(text: string): QrTextKind {
  const trimmed = text.trim()
  return KINDS.find(([prefix]) => trimmed.startsWith(prefix))?.[1] ?? 'unknown'
}

// Returns the text after `prefix`, or throws.
export function qrPayload(text: string, prefix: string): string {
  const trimmed = text.trim()
  if (trimmed.startsWith(prefix)) return trimmed.slice(prefix.length)
  if (trimmed.startsWith(DEVICE_LINK_QR_PREFIX)) fail('wrong-purpose')
  return fail('unsupported-format')
}

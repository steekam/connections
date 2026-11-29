// Printed recovery kit (crypto-design §5): a 32-byte random secret, printed as 24 BIP39 English
// words (with the BIP39 checksum) and as a QR code. It derives the kit id the server looks the
// kit up by, an auth key for the server, the unlock key that wraps the UMK, and the backup key.
import { fromBase32, toBase32 } from './codec'
import { fail } from './errors'
import { KdfContext } from './formats'
import { INTERNAL, SecretHandle, reveal } from './handles'
import { KEY_BYTES, equalBytes, kdf, sha256, zero } from './primitives'
import { randomBytes } from './random'
import { type UnlockKey, unlockKeyFromBytes } from './umk'
import { WORDLIST } from './wordlist'

export const RECOVERY_WORD_COUNT = 24
export const RECOVERY_QR_PREFIX = 'TAWI-RK1:'

export class RecoveryKit extends SecretHandle {
  readonly kind = 'recovery-kit'
}

export function generateRecoveryKit(): RecoveryKit {
  return new RecoveryKit(INTERNAL, [randomBytes(KEY_BYTES)])
}

export function recoveryKitSecret(kit: RecoveryKit): Uint8Array {
  return reveal(kit)
}

const WORD_INDEX: ReadonlyMap<string, number> = new Map(
  WORDLIST.map((word, index) => [word, index]),
)

async function checksumByte(entropy: Uint8Array): Promise<number> {
  const digest = await sha256(entropy)
  return digest[0]!
}

// BIP39 entropy-to-mnemonic for 256 bits: 32 bytes plus 8 checksum bits, read as 24 11-bit indexes.
async function entropyToWords(entropy: Uint8Array): Promise<string[]> {
  const bits = new Uint8Array(33)
  bits.set(entropy)
  bits[32] = await checksumByte(entropy)
  const words: string[] = []
  for (let i = 0; i < RECOVERY_WORD_COUNT; i++) words.push(WORDLIST[readBits(bits, i * 11, 11)]!)
  zero(bits)
  return words
}

function readBits(bytes: Uint8Array, start: number, count: number): number {
  let value = 0
  for (let i = 0; i < count; i++) {
    const bit = start + i
    value = (value << 1) | ((bytes[bit >>> 3]! >>> (7 - (bit & 7))) & 1)
  }
  return value
}

function writeBits(bytes: Uint8Array, start: number, count: number, value: number): void {
  for (let i = 0; i < count; i++) {
    const bit = start + i
    if ((value >>> (count - 1 - i)) & 1) bytes[bit >>> 3]! |= 0x80 >>> (bit & 7)
  }
}

export async function recoveryKitWords(kit: RecoveryKit): Promise<string[]> {
  return entropyToWords(reveal(kit))
}

export function recoveryKitQrText(kit: RecoveryKit): string {
  return RECOVERY_QR_PREFIX + toBase32(reveal(kit))
}

export function recoveryKitFromQrText(text: string): RecoveryKit {
  const trimmed = text.trim()
  if (!trimmed.startsWith(RECOVERY_QR_PREFIX)) fail('unsupported-format')
  const secret = fromBase32(trimmed.slice(RECOVERY_QR_PREFIX.length))
  if (secret.length !== KEY_BYTES) fail('malformed')
  return new RecoveryKit(INTERNAL, [secret])
}

// --- Typing the words ------------------------------------------------------------------------

export interface RecoveryWordCheck {
  // One entry per word the user typed, in order. `word` is the list word it matched, or null.
  words: { input: string; word: string | null }[]
  // True when there are exactly 24 words and every one matched. The checksum is checked by
  // recoveryKitFromWords.
  complete: boolean
}

// Lower-case, strip accents, and split on anything that is not a letter, so "1. Abandon,"
// and numbered lists copied from the kit work.
function tokenize(input: string | readonly string[]): string[] {
  const text = typeof input === 'string' ? input : input.join(' ')
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((token) => token.length > 0)
}

// Every BIP39 word is unique in its first four letters, so four letters are enough to type.
function matchWord(token: string): string | null {
  if (WORD_INDEX.has(token)) return token
  if (token.length < 4) return null
  const matches = WORDLIST.filter((word) => word.startsWith(token))
  return matches.length === 1 ? matches[0]! : null
}

export function checkRecoveryWords(input: string | readonly string[]): RecoveryWordCheck {
  const words = tokenize(input).map((token) => ({ input: token, word: matchWord(token) }))
  const complete =
    words.length === RECOVERY_WORD_COUNT && words.every((entry) => entry.word !== null)
  return { words, complete }
}

// Autocomplete for the word-entry screen.
export function suggestRecoveryWords(prefix: string, limit = 5): string[] {
  const token = tokenize(prefix)[0]
  if (token === undefined) return []
  return WORDLIST.filter((word) => word.startsWith(token)).slice(0, limit)
}

export async function recoveryKitFromWords(
  input: string | readonly string[],
): Promise<RecoveryKit> {
  const check = checkRecoveryWords(input)
  if (!check.complete) fail('malformed', 'expected 24 known words')
  const bits = new Uint8Array(33)
  check.words.forEach((entry, i) => writeBits(bits, i * 11, 11, WORD_INDEX.get(entry.word!)!))
  const entropy = bits.slice(0, KEY_BYTES)
  const expected = Uint8Array.of(await checksumByte(entropy))
  const valid = equalBytes(expected, bits.subarray(32))
  zero(bits)
  if (!valid) {
    zero(entropy)
    return fail('bad-checksum')
  }
  return new RecoveryKit(INTERNAL, [entropy])
}

// --- Derived keys ----------------------------------------------------------------------------

export interface RecoveryKitKeys {
  // Public lookup handle stored in recovery_kits.kit_id.
  kitId: Uint8Array
  // Sent to the server, which stores SHA-256(authKey) as auth_verifier.
  authKey: Uint8Array
  // Wraps the UMK (recovery_kits.wrapped_umk).
  unlockKey: UnlockKey
}

export function recoveryKitKeys(kit: RecoveryKit): RecoveryKitKeys {
  const secret = reveal(kit)
  return {
    kitId: kdf(secret, 1, KdfContext.kitId, 16),
    authKey: kdf(secret, 2, KdfContext.kitAuth),
    unlockKey: unlockKeyFromBytes('recovery-kit', kdf(secret, 3, KdfContext.kitKek)),
  }
}

// The strength rule for new passwords and backup passwords. Whoever holds the database or a backup
// file can try passwords offline, one Argon2id per guess, so a common password undoes the
// encryption. Sign-in does not apply the rule: it must accept what the person already set.
import { fail } from './errors'
import { randomBytes } from './random'
import {
  type PasswordParams,
  type PasswordUnlock,
  createPasswordParams,
  derivePasswordUnlock,
} from './unlock'
import { WORDLIST } from './wordlist'

export const MIN_PASSWORD_LENGTH = 10
export const PASSPHRASE_WORDS = 5

export type PasswordWeakness = 'too-short' | 'digits-only' | 'repetitive' | 'common'

// A short list of the bases people reach for. A password counts as common when it is one of these
// with only digits and symbols around it, such as "Password123!".
const COMMON = new Set(
  (
    'abcdefghij abcdefghijk abcd abc admin administrator android apple arsenal asdfghjkl ' +
    'asdfghjkl; baseball basketball blessed blessing butterfly changeme charlie chelsea chocolate ' +
    'computer dragon facebook family football forever freedom friends godisgood godislove google ' +
    'heaven hello hellohello iloveyou iloveyouso internet iphone jesus jesuschrist jesusislord ' +
    'kenya liverpool login lovely lovelove loveyou manchester manchesterunited master michael ' +
    'monkey mother mypassword mypasswords nairobi nigeria p@ssw0rd p@ssword pass passw0rd ' +
    'passwd password passwords princess qazwsxedc qwerty qwertyui qwertyuiop samsung secret ' +
    'shadow soccer starwars summer sunshine superman tanzania tawi tawifamily test trustno ' +
    'uganda welcome whatever zaq12wsx zxcvbnm myfamily mychildren ilovemyfamily letmein ' +
    'letmeinplease qwerty1234 passwordpassword asdfasdf'
  ).split(' '),
)

function repetitive(password: string): boolean {
  if (new Set(password).size < 5) return true
  for (let unit = 1; unit <= 4; unit++) {
    if (password === password.slice(0, unit).repeat(Math.ceil(password.length / unit))) return true
  }
  return false
}

export function passwordWeakness(password: string): PasswordWeakness | undefined {
  const normalised = password.normalize('NFC')
  if ([...normalised].length < MIN_PASSWORD_LENGTH) return 'too-short'
  // Phone numbers and dates.
  if (/^[\d\s+()./-]+$/.test(normalised)) return 'digits-only'
  const folded = normalised.toLowerCase().replace(/\s+/g, '')
  if (repetitive(folded)) return 'repetitive'
  const core = folded.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '')
  if (core.length < 4 || COMMON.has(folded) || COMMON.has(core)) return 'common'
  return undefined
}

export function assertStrongPassword(password: string): void {
  const weakness = passwordWeakness(password)
  if (weakness !== undefined) fail('weak-password', weakness)
}

// A passphrase to offer instead of an invented password: five words of the BIP39 list, 55 bits.
export function generatePassphrase(words = PASSPHRASE_WORDS): string {
  if (!Number.isInteger(words) || words < PASSPHRASE_WORDS) fail('invalid-argument', 'words')
  const bytes = randomBytes(words * 2)
  return Array.from(
    { length: words },
    // 2048 divides 65536, so the low 11 bits are uniform.
    (_, i) => WORDLIST[((bytes[i * 2]! << 8) | bytes[i * 2 + 1]!) & 2047]!,
  ).join(' ')
}

// Setting or changing a password. Signing in uses derivePasswordUnlock.
export async function createPasswordUnlock(
  password: string,
): Promise<PasswordUnlock & { params: PasswordParams }> {
  assertStrongPassword(password)
  const params = createPasswordParams()
  return { params, ...(await derivePasswordUnlock(password, params)) }
}

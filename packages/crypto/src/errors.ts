export type CryptoErrorCode =
  | 'not-initialised'
  | 'invalid-argument'
  | 'malformed'
  | 'unsupported-format'
  | 'wrong-context'
  | 'decrypt-failed'
  | 'bad-signature'
  | 'bad-checksum'
  | 'unknown-epoch'
  | 'replay'
  | 'weak-parameters'
  | 'weak-password'
  | 'wrong-purpose'
  | 'stale'
  | 'gap'
  | 'broken-chain'
  | 'unconfirmed-identity'
  | 'mismatch'
  | 'too-early'
  | 'expired'
  | 'bad-log'
  | 'fork'
  | 'unauthorised'
  | 'not-enough-shares'
  | 'disposed'

// Messages are fixed per code so that errors never carry secret or attacker-chosen data.
const MESSAGES: Record<CryptoErrorCode, string> = {
  'not-initialised': 'Call init() before using @tawi/crypto',
  'invalid-argument': 'Invalid argument',
  malformed: 'Malformed input',
  'unsupported-format': 'Unsupported format or version',
  'wrong-context': 'Data belongs to a different context',
  'decrypt-failed': 'Decryption failed',
  'bad-signature': 'Signature check failed',
  'bad-checksum': 'Checksum check failed',
  'unknown-epoch': 'No key for this epoch',
  replay: 'Replayed or reordered message',
  'weak-parameters': 'Key derivation parameters are below the minimum',
  'weak-password': 'This password is too easy to guess',
  'wrong-purpose': 'This is a code for adding a new phone. Only use it in Settings',
  stale: 'Older than a version already seen',
  gap: 'An earlier message from this device is missing',
  'broken-chain': 'This message does not follow the one before it from the same device',
  'unconfirmed-identity': 'Scan their QR code or compare safety codes first',
  mismatch: 'These values do not match',
  'too-early': 'The waiting time has not passed',
  expired: 'This code has expired',
  'bad-log': 'The membership log breaks its rules',
  fork: 'The membership log does not match what was seen before',
  unauthorised: 'The author was not allowed to write this',
  'not-enough-shares': 'Not enough recovery shares',
  disposed: 'Key was disposed',
}

export class CryptoError extends Error {
  readonly code: CryptoErrorCode
  // The member whose signed message did not fit, to name them in a warning.
  readonly accountId: string | undefined

  constructor(code: CryptoErrorCode, detail?: string, accountId?: string) {
    super(detail === undefined ? MESSAGES[code] : `${MESSAGES[code]}: ${detail}`)
    this.name = 'CryptoError'
    this.code = code
    this.accountId = accountId
  }
}

export function fail(code: CryptoErrorCode, detail?: string): never {
  throw new CryptoError(code, detail)
}

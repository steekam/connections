// Encrypted backup files the user saves to their own cloud storage (brief 25). The key comes from
// the printed recovery kit or from a separate backup password, never from the server. The cloud
// provider sees only a padded ciphertext.
import { Reader, Writer, concat } from './codec'
import { fail } from './errors'
import { Format, KdfContext, readPrefix, writePrefix } from './formats'
import { KEY_BYTES, equalBytes, kdf, zero } from './primitives'
import { assertStrongPassword } from './password'
import { type RecoveryKit, recoveryKitSecret } from './recovery-kit'
import { decryptStream, encryptStream } from './stream'
import {
  type PasswordParams,
  argon2id,
  assertPasswordParams,
  createPasswordParams,
  normalisePassword,
} from './unlock'

const SOURCE_KIT = 1
const SOURCE_PASSWORD = 2
const KIT_HINT_BYTES = 16

export type BackupSecret = { recoveryKit: RecoveryKit } | { password: string }

export interface BackupInfo {
  keySource: 'recovery-kit' | 'password'
  // Milliseconds since the Unix epoch. Authenticated only once the backup decrypts.
  createdAt: number
}

interface ParsedHeader extends BackupInfo {
  header: Uint8Array
  body: Uint8Array
  kitHint?: Uint8Array
  params?: PasswordParams
}

function kitHint(kit: RecoveryKit): Uint8Array {
  return kdf(recoveryKitSecret(kit), 5, KdfContext.kitBackupHint, KIT_HINT_BYTES)
}

function parseHeader(file: Uint8Array): ParsedHeader {
  const reader = new Reader(file)
  readPrefix(reader, Format.backup)
  const source = reader.u8()
  let parsed: Omit<ParsedHeader, 'header' | 'body' | 'createdAt'>
  if (source === SOURCE_KIT) {
    parsed = { keySource: 'recovery-kit', kitHint: reader.fixed(KIT_HINT_BYTES) }
  } else if (source === SOURCE_PASSWORD) {
    const salt = reader.fixed(16)
    const opslimit = reader.u32()
    const memlimit = reader.u32()
    parsed = { keySource: 'password', params: { salt, opslimit, memlimit } }
  } else {
    return fail('unsupported-format')
  }
  const createdAt = reader.u64()
  return { ...parsed, createdAt, header: file.slice(0, reader.position), body: reader.rest() }
}

export function inspectBackup(file: Uint8Array): BackupInfo {
  const { keySource, createdAt } = parseHeader(file)
  return { keySource, createdAt }
}

export async function encryptBackup(
  secret: BackupSecret,
  data: Uint8Array,
  options: { createdAt: number; passwordParams?: PasswordParams },
): Promise<Uint8Array> {
  const writer = writePrefix(new Writer(), Format.backup)
  let key: Uint8Array
  if ('recoveryKit' in secret) {
    writer.u8(SOURCE_KIT).fixed(kitHint(secret.recoveryKit), KIT_HINT_BYTES)
    key = kdf(recoveryKitSecret(secret.recoveryKit), 4, KdfContext.kitBackup)
  } else {
    assertStrongPassword(secret.password)
    const params = options.passwordParams ?? createPasswordParams()
    assertPasswordParams(params)
    writer.u8(SOURCE_PASSWORD).fixed(params.salt, 16).u32(params.opslimit).u32(params.memlimit)
    key = await passwordKey(secret.password, params)
  }
  const header = writer.u64(options.createdAt).finish()
  try {
    return concat(header, encryptStream(key, data, header, header.length))
  } finally {
    zero(key)
  }
}

function passwordKey(password: string, params: PasswordParams): Promise<Uint8Array> {
  const normalised = normalisePassword(password)
  return argon2id(KEY_BYTES, normalised, params.salt, params.opslimit, params.memlimit)
}

export async function decryptBackup(
  secret: BackupSecret,
  file: Uint8Array,
): Promise<{ data: Uint8Array; createdAt: number }> {
  const parsed = parseHeader(file)
  let key: Uint8Array
  if ('recoveryKit' in secret) {
    if (parsed.kitHint === undefined) return fail('wrong-context', 'backup uses a password')
    // A mismatched hint means a different kit; say so instead of a generic decryption error.
    if (!equalBytes(parsed.kitHint, kitHint(secret.recoveryKit))) fail('wrong-context', 'other kit')
    key = kdf(recoveryKitSecret(secret.recoveryKit), 4, KdfContext.kitBackup)
  } else {
    if (parsed.params === undefined) return fail('wrong-context', 'backup uses a recovery kit')
    assertPasswordParams(parsed.params)
    key = await passwordKey(secret.password, parsed.params)
  }
  try {
    return { data: decryptStream(key, parsed.body, parsed.header), createdAt: parsed.createdAt }
  } finally {
    zero(key)
  }
}

// Format identifiers, versions and domain-separation labels. FORMATS.md documents each one.
// Every binary format starts with [formatId, version]. A reader rejects any other pair.
import { fail } from './errors'
import { Reader, Writer, utf8 } from './codec'

export const Format = {
  envelope: 0x01,
  treeKeyWrap: 0x02,
  keyring: 0x03,
  umkWrap: 0x04,
  keyBundle: 0x05,
  deviceCertificate: 0x06,
  keyWrap: 0x07,
  blob: 0x08,
  blobKey: 0x09,
  localData: 0x0a,
  invitePayload: 0x0b,
  recoveryShare: 0x0c,
  deviceLink: 0x0d,
  backup: 0x0e,
  logEntry: 0x0f,
  inviteAttestation: 0x10,
  accountVault: 0x11,
  recoveryApproval: 0x12,
  helperNote: 0x13,
  formAnswer: 0x14,
  formLinkRecord: 0x15,
  formPhoto: 0x16,
} as const

export type FormatId = (typeof Format)[keyof typeof Format]

export const VERSION_1 = 1

export function writePrefix(writer: Writer, format: FormatId): Writer {
  return writer.u8(format).u8(VERSION_1)
}

export function readPrefix(reader: Reader, format: FormatId): void {
  const id = reader.u8()
  const version = reader.u8()
  if (id !== format || version !== VERSION_1) fail('unsupported-format')
}

// crypto_kdf_derive_from_key contexts: exactly 8 ASCII characters each.
export const KdfContext = {
  vault: 'vault___',
  wrapLocal: 'local___',
  bundle: 'bundle__',
  passkey: 'passkey_',
  treeDoc: 'treedoc_',
  treeInbox: 'inbox___',
  treeRef: 'sameref_',
  treeRing: 'keyring_',
  treeBlobKey: 'blobkey_',
  kitId: 'rkitid__',
  kitAuth: 'rkitauth',
  kitKek: 'rkitkek_',
  kitBackup: 'backup__',
  kitBackupHint: 'bkphint_',
  social: 'social__',
  requestProof: 'reqproof',
  linkProof: 'linkprof',
  inviteLink: 'invlink_',
  inviteProof: 'invproof',
  inviteBind: 'invbind_',
  inviteSign: 'invsign_',
} as const

// Ed25519 signatures always cover `tawi:<purpose>:v1` || 0x00 || payload, so a signature made for
// one purpose can never verify as another.
export function signingMessage(purpose: string, payload: Uint8Array): Uint8Array {
  return new Writer()
    .raw(utf8(`tawi:${purpose}:v1`))
    .u8(0)
    .raw(payload)
    .finish()
}

export const ReservedSignPurpose = {
  envelope: 'envelope',
  deviceCertificate: 'device-cert',
  // Signed with the identity key, not a device key.
  recoveryShare: 'recovery-share',
  membership: 'membership',
  // Signed with the identity key.
  masterKeyRotation: 'master-key-rotation',
  // Signed with the trustee's identity key, and with the owner's.
  recoveryApproval: 'recovery-approval',
  recoveryOwnerApproval: 'recovery-owner-ok',
  // Signed with the key an invite link gives.
  inviteRedemption: 'invite-redemption',
} as const

// Labels for BLAKE2b and MAC inputs, same shape as signing messages.
export function label(name: string): Uint8Array {
  return new Writer()
    .raw(utf8(`tawi:${name}:v1`))
    .u8(0)
    .finish()
}

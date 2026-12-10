// Invite links (crypto-design §7, brief 21 and 22). The URL fragment carries a 32-byte secret the
// server never sees. Join mode (default) authenticates both sides and needs the owner's approval;
// view mode also carries the tree key for short-lived read-only access. An optional 6-digit code,
// read aloud over the phone, is mixed into the secret so a leaked link alone is not enough.
import { Reader, Writer, assertBytes, assertId, concat, fromBase64Url, toBase64Url } from './codec'
import { fail } from './errors'
import { Format, KdfContext, label, readPrefix, writePrefix } from './formats'
import { INTERNAL, SecretHandle, reveal } from './handles'
import type { Identity } from './identity'
import { type InviteeKeys, inviteeFields, redemptionMessage } from './invite-signature'
import type { LogHead } from './membership'
import { padToBucket, unpadBucket } from './padding'
import {
  KEY_BYTES,
  NONCE_BYTES,
  PUBLIC_KEY_BYTES,
  aeadDecrypt,
  aeadEncrypt,
  hash,
  kdf,
  mac,
  sha256,
  signDetached,
  signKeyPairFromSeed,
  verifyMac,
  zero,
} from './primitives'
import { randomBelow, randomBytes } from './random'
import { type TreeKey, treeKeyBytes, treeKeyFromBytes } from './tree-keys'
import { argon2id } from './unlock'
import { VerifiedIdentity } from './verified-identity'

export type InviteMode = 'join' | 'view'
export type InviteRole = 'viewer' | 'editor' | 'owner'

const MODE_CODES: Record<InviteMode, number> = { join: 1, view: 2 }
const ROLE_CODES: Record<InviteRole, number> = { viewer: 1, editor: 2, owner: 3 }
const MODES = new Map<number, InviteMode>([
  [1, 'join'],
  [2, 'view'],
])
const ROLES = new Map<number, InviteRole>([
  [1, 'viewer'],
  [2, 'editor'],
  [3, 'owner'],
])

const FRAGMENT_VERSION = '1'
const SPOKEN_CODE_FLAG = 'c'
export const SPOKEN_CODE_DIGITS = 6
const FLAG_SPOKEN_CODE = 0x01
const MAX_TEXT_BYTES = 256

// Spoken-code stretching: libsodium's "interactive" Argon2id cost.
const CODE_OPSLIMIT = 2
const CODE_MEMLIMIT = 64 * 1024 * 1024

// The fragment secret, after parsing a link.
export class InviteLink extends SecretHandle {
  readonly kind = 'invite-link'

  constructor(
    token: typeof INTERNAL,
    readonly inviteId: string,
    readonly requiresSpokenCode: boolean,
    secret: Uint8Array,
  ) {
    super(token, [secret])
  }
}

// Keys derived from the fragment secret (and spoken code, if any).
export class InviteKeys extends SecretHandle {
  readonly kind = 'invite-keys'
  // Private, so that printing or serialising the handle does not leak it.
  readonly #proof: Uint8Array

  constructor(
    token: typeof INTERNAL,
    readonly inviteId: string,
    readonly requiresSpokenCode: boolean,
    proof: Uint8Array,
    linkKey: Uint8Array,
    bindKey: Uint8Array,
    signSeed: Uint8Array,
  ) {
    super(token, [linkKey, bindKey, proof, signSeed])
    this.#proof = proof
  }

  // Bearer value the invitee posts to redeem; the server stores only SHA-256(proof).
  get proof(): Uint8Array {
    return this.#proof
  }
}

export function parseInviteFragment(fragment: string): InviteLink {
  const text = fragment.startsWith('#') ? fragment.slice(1) : fragment
  const parts = text.split('.')
  if (parts.length !== 3) fail('malformed', 'invite link')
  const [version, inviteId, secretText] = parts as [string, string, string]
  let requiresSpokenCode: boolean
  if (version === FRAGMENT_VERSION) requiresSpokenCode = false
  else if (version === FRAGMENT_VERSION + SPOKEN_CODE_FLAG) requiresSpokenCode = true
  else return fail('unsupported-format')
  assertId(inviteId, 'inviteId')
  const secret = fromBase64Url(secretText)
  if (secret.length !== KEY_BYTES) fail('malformed', 'invite secret')
  return new InviteLink(INTERNAL, inviteId, requiresSpokenCode, secret)
}

function normaliseSpokenCode(code: string): string {
  const digits = code.replace(/[\s-]/g, '')
  if (!new RegExp(`^[0-9]{${SPOKEN_CODE_DIGITS}}$`).test(digits)) {
    fail('invalid-argument', 'spoken code must be 6 digits')
  }
  return digits
}

export async function unlockInvite(link: InviteLink, spokenCode?: string): Promise<InviteKeys> {
  if (link.requiresSpokenCode !== (spokenCode !== undefined)) {
    fail('invalid-argument', link.requiresSpokenCode ? 'spoken code required' : 'no spoken code')
  }
  // A copy, so that disposing the link while Argon2id runs cannot derive keys from zeros.
  const secret = new Uint8Array(reveal(link))
  let effective: Uint8Array = secret
  if (spokenCode !== undefined) {
    const salt = hash(16, concat(label('invite-code-salt'), secret))
    const stretched = await argon2id(
      32,
      normaliseSpokenCode(spokenCode),
      salt,
      CODE_OPSLIMIT,
      CODE_MEMLIMIT,
    )
    effective = hash(32, concat(label('invite-code'), stretched), secret)
    zero(stretched)
  }
  const keys = new InviteKeys(
    INTERNAL,
    link.inviteId,
    link.requiresSpokenCode,
    kdf(effective, 2, KdfContext.inviteProof),
    kdf(effective, 1, KdfContext.inviteLink),
    kdf(effective, 3, KdfContext.inviteBind),
    kdf(effective, 4, KdfContext.inviteSign),
  )
  zero(secret, effective)
  return keys
}

export async function inviteProofHash(keys: InviteKeys): Promise<Uint8Array> {
  return sha256(keys.proof)
}

export interface InviteDetails {
  mode: InviteMode
  role: InviteRole
  inviterAccountId: string
  inviterSignPublicKey: Uint8Array
  inviterBoxPublicKey: Uint8Array
  // The tree the invite is for. The newcomer accepts only that tree's log.
  treeId: string
  inviterName: string
  treeTitleHint: string
  // The head of the inviter's replayed log: the anchor for the tree's log.
  logHead: LogHead
}

export interface InvitePayload extends InviteDetails {
  // View mode only.
  treeKey?: TreeKey
  // View mode, when the link may show living people's details.
  detailsKey?: TreeKey
}

function payloadHeader(inviteId: string, requiresSpokenCode: boolean): Uint8Array {
  return writePrefix(new Writer(), Format.invitePayload)
    .id(inviteId, 'inviteId')
    .u8(requiresSpokenCode ? FLAG_SPOKEN_CODE : 0)
    .finish()
}

function encodePayload(
  details: InviteDetails,
  { treeKey, detailsKey }: Pick<InvitePayload, 'treeKey' | 'detailsKey'>,
): Uint8Array {
  assertBytes(details.inviterSignPublicKey, PUBLIC_KEY_BYTES, 'inviterSignPublicKey')
  assertBytes(details.inviterBoxPublicKey, PUBLIC_KEY_BYTES, 'inviterBoxPublicKey')
  const writer = new Writer()
    .u8(MODE_CODES[details.mode])
    .u8(ROLE_CODES[details.role])
    .id(details.inviterAccountId, 'inviterAccountId')
    .fixed(details.inviterSignPublicKey, PUBLIC_KEY_BYTES)
    .fixed(details.inviterBoxPublicKey, PUBLIC_KEY_BYTES)
    .id(details.treeId, 'treeId')
    .str(details.inviterName, MAX_TEXT_BYTES)
    .str(details.treeTitleHint, MAX_TEXT_BYTES)
    .u64(details.logHead.seq)
    .fixed(details.logHead.hash, KEY_BYTES)
  if (treeKey !== undefined) {
    writer.u32(treeKey.epoch).fixed(treeKeyBytes(treeKey), KEY_BYTES)
    writer.u8(detailsKey === undefined ? 0 : 1)
    if (detailsKey !== undefined) writer.fixed(treeKeyBytes(detailsKey), KEY_BYTES)
  }
  return writer.finish()
}

function decodePayload(plaintext: Uint8Array): InvitePayload {
  const reader = new Reader(plaintext)
  const mode = MODES.get(reader.u8())
  const role = ROLES.get(reader.u8())
  if (mode === undefined || role === undefined) return fail('malformed')
  const details: InviteDetails = {
    mode,
    role,
    inviterAccountId: reader.id(),
    inviterSignPublicKey: reader.fixed(PUBLIC_KEY_BYTES),
    inviterBoxPublicKey: reader.fixed(PUBLIC_KEY_BYTES),
    treeId: reader.id(),
    inviterName: reader.str(MAX_TEXT_BYTES),
    treeTitleHint: reader.str(MAX_TEXT_BYTES),
    logHead: { seq: reader.u64(), hash: reader.fixed(KEY_BYTES) },
  }
  if (mode === 'join') {
    reader.end()
    return details
  }
  if (role !== 'viewer') fail('malformed', 'view links are read-only')
  const epoch = reader.u32()
  const treeKey = treeKeyFromBytes(details.treeId, epoch, reader.fixed(KEY_BYTES))
  const hasDetails = reader.u8()
  if (hasDetails > 1) fail('malformed')
  if (hasDetails === 0) {
    reader.end()
    return { ...details, treeKey }
  }
  const detailsBytes = reader.fixed(KEY_BYTES)
  reader.end()
  const detailsKey = treeKeyFromBytes(details.treeId, epoch, detailsBytes, 'details')
  return { ...details, treeKey, detailsKey }
}

export interface CreateInviteOptions {
  inviteId: string
  mode: InviteMode
  role: InviteRole
  // The identity the tree's log records for the inviter.
  inviter: Identity
  inviterAccountId: string
  treeId: string
  inviterName: string
  treeTitleHint: string
  // Required in view mode, forbidden in join mode.
  treeKey?: TreeKey
  // View mode only, and only when the share may show living people's details.
  detailsKey?: TreeKey
  // The head of the inviter's replayed log.
  logHead: LogHead
  withSpokenCode?: boolean
}

export interface CreatedInvite {
  // Goes after '#' in https://<app>/j#<fragment>. Keep it in the vault to check bindings later.
  fragment: string
  // Read aloud to the invitee; never sent with the link.
  spokenCode?: string
  // Uploaded to the server.
  proofHash: Uint8Array
  sealedPayload: Uint8Array
  keys: InviteKeys
}

export async function createInvite(options: CreateInviteOptions): Promise<CreatedInvite> {
  const { inviteId, mode, role, treeKey } = options
  assertId(inviteId, 'inviteId')
  const { logHead } = options
  if (mode === 'view' && (treeKey === undefined || role !== 'viewer')) {
    fail('invalid-argument', 'view invites carry a tree key and the viewer role')
  }
  const { detailsKey } = options
  if (mode === 'join' && (treeKey !== undefined || detailsKey !== undefined)) {
    fail('invalid-argument', 'join invites carry no key')
  }
  if (treeKey !== undefined && (treeKey.treeId !== options.treeId || treeKey.scope !== 'main')) {
    fail('invalid-argument', 'not the main key of this tree')
  }
  if (
    detailsKey !== undefined &&
    (detailsKey.treeId !== options.treeId ||
      detailsKey.scope !== 'details' ||
      detailsKey.epoch !== treeKey?.epoch)
  ) {
    fail('invalid-argument', 'not the details key of this epoch')
  }
  const withCode = options.withSpokenCode === true
  const secret = randomBytes(KEY_BYTES)
  const fragment = `${FRAGMENT_VERSION}${withCode ? SPOKEN_CODE_FLAG : ''}.${inviteId}.${toBase64Url(secret)}`
  zero(secret)
  let spokenCode: string | undefined
  if (withCode) {
    spokenCode = ''
    for (let i = 0; i < SPOKEN_CODE_DIGITS; i++) spokenCode += String(randomBelow(10))
  }
  const link = parseInviteFragment(fragment)
  const keys = await unlockInvite(link, spokenCode)
  link.dispose()
  const header = payloadHeader(inviteId, withCode)
  const plaintext = padToBucket(
    encodePayload(
      {
        mode,
        role,
        inviterAccountId: options.inviterAccountId,
        inviterSignPublicKey: options.inviter.signPublicKey,
        inviterBoxPublicKey: options.inviter.boxPublicKey,
        treeId: options.treeId,
        inviterName: options.inviterName,
        treeTitleHint: options.treeTitleHint,
        logHead,
      },
      { treeKey, detailsKey },
    ),
  )
  const { nonce, ciphertext } = aeadEncrypt(reveal(keys, 0), plaintext, header)
  zero(plaintext)
  const created: CreatedInvite = {
    fragment,
    proofHash: await inviteProofHash(keys),
    sealedPayload: concat(header, nonce, ciphertext),
    keys,
  }
  if (spokenCode !== undefined) created.spokenCode = spokenCode
  return created
}

export function openInvitePayload(keys: InviteKeys, sealedPayload: Uint8Array): InvitePayload {
  const reader = new Reader(sealedPayload)
  readPrefix(reader, Format.invitePayload)
  if (reader.id() !== keys.inviteId) fail('wrong-context')
  const flags = reader.u8()
  if (flags !== (keys.requiresSpokenCode ? FLAG_SPOKEN_CODE : 0)) fail('wrong-context')
  const header = sealedPayload.slice(0, reader.position)
  const nonce = reader.fixed(NONCE_BYTES)
  const padded = aeadDecrypt(reveal(keys, 0), nonce, reader.rest(), header)
  try {
    return decodePayload(unpadBucket(padded))
  } finally {
    zero(padded)
  }
}

function bindingMessage(inviteId: string, invitee: InviteeKeys): Uint8Array {
  return inviteeFields(new Writer().raw(label('invite-binding')), inviteId, invitee).finish()
}

// Invitee: MAC over their own public keys, posted with the redemption.
export function inviteBindingMac(keys: InviteKeys, invitee: InviteeKeys): Uint8Array {
  return mac(bindingMessage(keys.inviteId, invitee), reveal(keys, 1))
}

// Inviter: posted in the invite record, for the tree's other owners.
export function inviteSignPublicKey(keys: InviteKeys): Uint8Array {
  const { publicKey, secretKey } = signKeyPairFromSeed(reveal(keys, 3))
  zero(secretKey)
  return publicKey
}

// Invitee: posted with the redemption, for the owners who do not hold the link.
export function signRedemption(keys: InviteKeys, invitee: InviteeKeys): Uint8Array {
  const { secretKey } = signKeyPairFromSeed(reveal(keys, 3))
  const signature = signDetached(redemptionMessage(keys.inviteId, invitee), secretKey)
  zero(secretKey)
  return signature
}

// Inviter: a server that swapped the invitee's keys cannot produce a valid MAC. The result is the
// only form of the invitee that wrapTreeKey accepts.
export function verifyInviteBinding(
  keys: InviteKeys,
  invitee: InviteeKeys,
  bindingMac: Uint8Array,
): VerifiedIdentity {
  if (!verifyMac(bindingMac, bindingMessage(keys.inviteId, invitee), reveal(keys, 1))) {
    fail('bad-signature', 'invite binding')
  }
  return new VerifiedIdentity(
    INTERNAL,
    'invite',
    invitee.accountId,
    invitee.signPublicKey,
    invitee.boxPublicKey,
  )
}

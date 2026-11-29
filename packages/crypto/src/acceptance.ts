// Which envelopes a client applies (crypto-design §6.2). Every decision depends only on signed
// data, so two clients that hold the same log and the same envelopes agree. These two functions are
// the only way to open an envelope from outside this package, so no caller can skip a check.
import { toBase64Url } from './codec'
import { CryptoError, fail } from './errors'
import { type OpenedEnvelope, type ReplayGuard, decryptEnvelope } from './envelope'
import { verifyDeviceCertificate } from './identity'
import {
  type EnvelopeKind,
  type KeyScope,
  type MemberRole,
  envelopeScope,
  mayWrite,
} from './log-wire'
import type { MembershipView } from './membership'
import { equalBytes } from './primitives'
import type { TreeKeyring } from './tree-keys'
import type { VaultKey } from './umk'
import { parseDeviceCertificate, parseEnvelope } from './wire'

// Which device owns each Yjs client id, per document (main and details are separate documents).
// The first claim wins, so callers must process envelopes in the server's `seq` order. Seed it from
// the owners a snapshot records. The sync package persists it.
export class ClientIdRegistry {
  private readonly owners: Map<string, string>

  constructor(state: Readonly<Record<string, string>> = {}) {
    this.owners = new Map(Object.entries(state))
  }

  // The base64url of the owning device's signing key.
  owner(scope: KeyScope, clientId: number): string | undefined {
    return this.owners.get(`${scope}/${clientId}`)
  }

  // All or nothing.
  claim(scope: KeyScope, devicePublicKey: Uint8Array, clientIds: readonly number[]): void {
    const device = toBase64Url(devicePublicKey)
    for (const clientId of clientIds) {
      const owner = this.owner(scope, clientId)
      if (owner !== undefined && owner !== device) {
        fail('unauthorised', 'client id belongs to another device')
      }
    }
    for (const clientId of clientIds) this.owners.set(`${scope}/${clientId}`, device)
  }

  toJSON(): Record<string, string> {
    return Object.fromEntries(this.owners)
  }
}

export interface TreeEnvelopeContext {
  // From replayMembershipLog.
  view: MembershipView
  keys: TreeKeyring
  // Only for members who hold the details key.
  detailsKeys?: TreeKeyring
  // The signing device's certificate, as served by the server. Verified here against the identity
  // the log records for that account in the envelope's epoch.
  certificate: Uint8Array
  // What this channel expects.
  kinds: readonly EnvelopeKind[]
  replayGuard: ReplayGuard
  clientIds: ClientIdRegistry
}

export type EnvelopeVerdict =
  | {
      status: 'accepted'
      envelope: OpenedEnvelope
      accountId: string
      deviceId: string
      devicePublicKey: Uint8Array
      // The author's role in that epoch, for example to prefer snapshots made by owners.
      role: MemberRole
    }
  // Not wrong, but not applicable yet: fetch the log (`epoch-ahead`, `log-behind`) or the missing
  // envelopes (`gap`) and try again.
  | { status: 'hold'; reason: 'epoch-ahead' | 'log-behind' | 'gap' }

// Throws CryptoError for an envelope that must never be applied.
export function openTreeEnvelope(
  envelope: Uint8Array,
  context: TreeEnvelopeContext,
): EnvelopeVerdict {
  const { header } = parseEnvelope(envelope)
  const { view, keys, detailsKeys, certificate, kinds, replayGuard, clientIds } = context
  if (
    header.streamId !== view.treeId ||
    keys.treeId !== view.treeId ||
    keys.scope !== 'main' ||
    (detailsKeys !== undefined &&
      (detailsKeys.treeId !== view.treeId || detailsKeys.scope !== 'details'))
  ) {
    fail('wrong-context', 'stream')
  }
  if (header.kind === 'vault' || !kinds.includes(header.kind)) fail('wrong-context', 'kind')
  if (header.epoch > view.epoch) return { status: 'hold', reason: 'epoch-ahead' }

  const claimed = parseDeviceCertificate(certificate)
  if (claimed.deviceId !== header.deviceId) fail('wrong-context', 'device')
  const grant = view.grant(claimed.accountId, header.epoch)
  if (grant === undefined) return fail('unauthorised', 'not a member in that epoch')
  const { accountId, deviceId, devicePublicKey } = verifyDeviceCertificate(
    certificate,
    grant.signPublicKey,
  )
  if (!mayWrite(grant.role, grant.details, header.kind)) fail('unauthorised', 'role')
  if (view.isRevoked({ accountId, deviceId, devicePublicKey }, header.epoch)) {
    fail('unauthorised', 'revoked device')
  }
  // An old key stays in the hands of whoever was removed: for a closed epoch, only what the
  // rotation recorded counts.
  if (
    header.epoch < view.epoch &&
    header.counter > view.cutoff(header.epoch, devicePublicKey, header.kind)
  ) {
    fail('unauthorised', 'written after the key was retired')
  }

  const opened = decryptEnvelope(envelope, {
    keys,
    ...(detailsKeys === undefined ? {} : { detailsKeys }),
    signer: { accountId, deviceId, publicKey: devicePublicKey },
    kinds,
  })
  const { logHead } = opened
  if (logHead.seq > view.head.seq) return { status: 'hold', reason: 'log-behind' }
  const seen = view.hashAt(logHead.seq)
  if (seen === undefined || !equalBytes(seen, logHead.hash)) {
    fail('fork', 'the author saw another log')
  }
  try {
    replayGuard.accept(opened.header, devicePublicKey)
  } catch (error) {
    if (error instanceof CryptoError && error.code === 'gap') {
      return { status: 'hold', reason: 'gap' }
    }
    throw error
  }
  // Snapshots hold everyone's structs, so ownership comes from updates (and from the owners a
  // snapshot records). A refused update still used its counter.
  if (header.kind === 'update' || header.kind === 'details-update') {
    clientIds.claim(envelopeScope(header.kind), devicePublicKey, opened.clientIds)
  }
  return {
    status: 'accepted',
    envelope: opened,
    accountId,
    deviceId,
    devicePublicKey,
    role: grant.role,
  }
}

// A record of the account's own vault, written by one of its devices.
export function openVaultEnvelope(
  envelope: Uint8Array,
  context: {
    key: VaultKey
    certificate: Uint8Array
    // The account's own identity key, from the opened key bundle.
    identitySignPublicKey: Uint8Array
    replayGuard: ReplayGuard
  },
): OpenedEnvelope {
  const { key, certificate, identitySignPublicKey, replayGuard } = context
  const { accountId, deviceId, devicePublicKey } = verifyDeviceCertificate(
    certificate,
    identitySignPublicKey,
  )
  if (accountId !== key.accountId) fail('wrong-context', 'account')
  const opened = decryptEnvelope(envelope, {
    keys: key,
    signer: { accountId, deviceId, publicKey: devicePublicKey },
    kinds: ['vault'],
  })
  replayGuard.accept(opened.header, devicePublicKey)
  return opened
}

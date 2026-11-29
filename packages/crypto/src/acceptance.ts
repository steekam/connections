// Which envelopes a client applies (crypto-design §6.2). Every decision depends only on signed
// data, so two clients that hold the same log and the same envelopes agree. These two functions are
// the only way to open an envelope from outside this package, so no caller can skip a check.
import { toBase64Url } from './codec'
import { CryptoError, fail } from './errors'
import {
  type OpenedEnvelope,
  type ReplayGuard,
  decryptEnvelope,
  envelopeHash,
  readEnvelopeContent,
} from './envelope'
import { INTERNAL } from './handles'
import { verifyDeviceCertificate } from './identity'
import {
  type EnvelopeKind,
  type KeyScope,
  type MemberRole,
  envelopeScope,
  mayWrite,
} from './log-wire'
import type { MembershipView } from './membership'
import { equalBytes, verifyDetached } from './primitives'
import type { TreeKeyring } from './tree-keys'
import type { VaultKey } from './umk'
import { envelopeSigningMessage, parseDeviceCertificate, parseEnvelope } from './wire'

// Which device owns each Yjs client id, per document (main and details are separate documents).
// A device comes to own an id by writing the update that starts it, so callers must process
// envelopes in the server's `seq` order. Ownership comes only from updates this reader verified:
// never copy it from a snapshot, whose maker could name anyone and so make readers refuse that
// person's updates. A reader who started from a snapshot owns no id from before it, and so refuses
// nothing on those ids. The sync package persists the state.
export class ClientIdRegistry {
  private readonly owners: Map<string, string>

  constructor(state: Readonly<Record<string, string>> = {}) {
    this.owners = new Map(Object.entries(state))
  }

  // The base64url of the owning device's signing key.
  owner(scope: KeyScope, clientId: number): string | undefined {
    return this.owners.get(`${scope}/${clientId}`)
  }

  // All or nothing. `clientIds` are the ids the update writes under; `starting` are those it
  // starts. Only a started id gets an owner: one that already had content may belong to anyone.
  claim(
    scope: KeyScope,
    devicePublicKey: Uint8Array,
    clientIds: readonly number[],
    starting: Iterable<number>,
  ): void {
    const device = toBase64Url(devicePublicKey)
    for (const clientId of clientIds) {
      const owner = this.owner(scope, clientId)
      if (owner !== undefined && owner !== device) {
        fail('unauthorised', 'client id belongs to another device')
      }
    }
    const started = new Set(starting)
    for (const clientId of clientIds) {
      if (started.has(clientId)) this.owners.set(`${scope}/${clientId}`, device)
    }
  }

  toJSON(): Record<string, string> {
    return Object.fromEntries(this.owners)
  }
}

const streamHash = (devicePublicKey: Uint8Array, kind: EnvelopeKind, hash: Uint8Array): string =>
  `${toBase64Url(devicePublicKey)}/${kind}/${toBase64Url(hash)}`

// Envelopes of closed epochs that lead, link by link, to a hash a rotation recorded.
export class ConfirmedEnvelopes {
  readonly #links: ReadonlySet<string>

  constructor(token: typeof INTERNAL, links: ReadonlySet<string>) {
    if (token !== INTERNAL) fail('invalid-argument', 'made by confirmClosedEnvelopes only')
    this.#links = links
  }

  has(devicePublicKey: Uint8Array, kind: EnvelopeKind, hash: Uint8Array): boolean {
    return this.#links.has(streamHash(devicePublicKey, kind, hash))
  }
}

// Walks each cutoff of the log back through the envelopes the server sent. Pass every envelope held
// from closed epochs (any order, several streams at once). No signature is checked here: the hash
// chain fixes every byte of each link, and openTreeEnvelope checks the signature before applying.
export function confirmClosedEnvelopes(
  view: MembershipView,
  envelopes: readonly Uint8Array[],
): ConfirmedEnvelopes {
  const byHash = new Map(
    envelopes.map((envelope) => [
      toBase64Url(envelopeHash(envelope)),
      parseEnvelope(envelope).header,
    ]),
  )
  const links = new Set<string>()
  for (const { devicePublicKey, kind, counter, hash } of view.cutoffs()) {
    let at = hash
    for (let expected = counter; expected >= 1; expected--) {
      const header = byHash.get(toBase64Url(at))
      if (header === undefined || header.kind !== kind || header.counter !== expected) break
      const link = streamHash(devicePublicKey, kind, at)
      // Walked already, from a later cutoff.
      if (links.has(link)) break
      links.add(link)
      at = header.prevHash
    }
  }
  return new ConfirmedEnvelopes(INTERNAL, links)
}

export interface TreeEnvelopeContext {
  // From replayMembershipLog.
  view: MembershipView
  keys: TreeKeyring
  // Only for members who hold the details key.
  detailsKeys?: TreeKeyring
  // Certificates as served by the server, at least every one it holds for the signing device: one
  // per identity the account has certified it under. The one that verifies against the identity
  // the log records for that account in the envelope's epoch counts, so old envelopes stay
  // readable after an identity is replaced.
  certificates: readonly Uint8Array[]
  // What this channel expects.
  kinds: readonly EnvelopeKind[]
  replayGuard: ReplayGuard
  clientIds: ClientIdRegistry
  // The Yjs client ids this update body starts: its structs begin at clock 0 and the document held
  // nothing under them yet. From the sync package, which parses the update.
  startingClientIds: (body: Uint8Array) => Iterable<number>
  // From confirmClosedEnvelopes, for envelopes of closed epochs other than the cutoff itself.
  confirmed?: ConfirmedEnvelopes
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
      // Written under the reader's own account with a key that is not theirs (review 3, M2). Do
      // not show it as the reader's own.
      notMine: boolean
    }
  // Not wrong, but not applicable yet: fetch the log (`epoch-ahead`, `log-behind`) or the missing
  // envelopes (`gap`: the earlier ones; `unconfirmed`: the later ones of a closed epoch, up to the
  // cutoff, for confirmClosedEnvelopes) and try again.
  | { status: 'hold'; reason: 'epoch-ahead' | 'log-behind' | 'gap' | 'unconfirmed' }

// The device that signed, by a certificate under the identity in force in the envelope's epoch.
// Any member can certify another's device under their own name (review 3, M1), so when several
// accounts certify the signing key, the author inside the ciphertext says which one wrote. The
// order of the certificates never matters.
function signingDevice(envelope: Uint8Array, context: TreeEnvelopeContext) {
  const { view, keys, detailsKeys, certificates, kinds } = context
  const { header, signature } = parseEnvelope(envelope)
  const claimed = certificates
    .map((certificate) => parseDeviceCertificate(certificate))
    .filter((certificate) => certificate.deviceId === header.deviceId)
  if (claimed.length === 0) fail('wrong-context', 'device')
  const members = claimed.flatMap((certificate) => {
    const grant = view.grant(certificate.accountId, header.epoch)
    return grant === undefined ? [] : [{ ...certificate, grant }]
  })
  if (members.length === 0) fail('unauthorised', 'not a member in that epoch')
  const certified = members.filter((certificate) =>
    verifyDetached(
      certificate.signature,
      certificate.signingMessage,
      certificate.grant.signPublicKey,
    ),
  )
  const signed = envelopeSigningMessage(envelope)
  const signers = certified.filter((certificate) =>
    verifyDetached(signature, signed, certificate.devicePublicKey),
  )
  // With no signer at all, decryptEnvelope reports the bad signature.
  const first = signers[0] ?? certified[0]
  if (first === undefined) return fail('bad-signature', 'certificate')
  if (signers.every((signer) => signer.accountId === first.accountId)) return first
  const { authorAccountId } = readEnvelopeContent(envelope, {
    keys,
    ...(detailsKeys === undefined ? {} : { detailsKeys }),
    kinds,
  })
  return (
    signers.find((signer) => signer.accountId === authorAccountId) ??
    fail('wrong-context', 'author')
  )
}

// Throws CryptoError for an envelope that must never be applied.
export function openTreeEnvelope(
  envelope: Uint8Array,
  context: TreeEnvelopeContext,
): EnvelopeVerdict {
  const { header } = parseEnvelope(envelope)
  const { view, keys, detailsKeys, kinds, replayGuard, clientIds } = context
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

  const { accountId, deviceId, devicePublicKey, grant } = signingDevice(envelope, context)
  if (!mayWrite(grant.role, grant.details, header.kind)) fail('unauthorised', 'role')
  if (view.isRevoked({ accountId, deviceId, devicePublicKey }, header.epoch)) {
    fail('unauthorised', 'revoked device')
  }
  // Nothing sealed in this epoch may reuse a place in the stream that an earlier rotation closed.
  const floor = view.floor(header.epoch, devicePublicKey, header.kind)
  if (header.counter <= floor.counter) fail('unauthorised', 'a counter of a closed epoch')
  if (header.counter === floor.counter + 1 && !equalBytes(header.prevHash, floor.hash)) {
    fail('broken-chain', 'does not follow the cutoff')
  }
  // An old key stays in the hands of whoever was removed: for a closed epoch, only the exact
  // envelopes the rotation recorded count, up to its cutoff and chained to it.
  const hash = envelopeHash(envelope)
  let unconfirmed = false
  if (header.epoch < view.epoch) {
    const cutoff = view.cutoff(header.epoch, devicePublicKey, header.kind)
    // These name the author: if that person is still a member, the app must warn rather than skip,
    // since a rotation may have left out their work (review 3, H1).
    if (cutoff === undefined || header.counter > cutoff.counter) {
      throw new CryptoError('unauthorised', 'written after the key was retired', accountId)
    }
    if (header.counter === cutoff.counter) {
      if (!equalBytes(hash, cutoff.hash)) {
        throw new CryptoError('unauthorised', 'not what the rotation recorded', accountId)
      }
    } else {
      unconfirmed = context.confirmed?.has(devicePublicKey, header.kind, hash) !== true
    }
  }

  let opened: OpenedEnvelope
  try {
    opened = decryptEnvelope(envelope, {
      keys,
      ...(detailsKeys === undefined ? {} : { detailsKeys }),
      signer: { accountId, deviceId, publicKey: devicePublicKey },
      kinds,
    })
  } catch (error) {
    // Signed by a member, under an epoch this reader holds: if it will not open, the author may
    // hold another key for that epoch, which is what a forked log looks like.
    if (error instanceof CryptoError && error.code === 'decrypt-failed') {
      throw new CryptoError(error.code, undefined, accountId)
    }
    throw error
  }
  const { logHead } = opened
  if (logHead.seq > view.head.seq) return { status: 'hold', reason: 'log-behind' }
  const seen = view.hashAt(logHead.seq)
  if (seen === undefined || !equalBytes(seen, logHead.hash)) {
    // Name the author: any member, a viewer through the inbox too, can claim a head that never was.
    throw new CryptoError('fork', 'the author saw another log', accountId)
  }
  if (unconfirmed) return { status: 'hold', reason: 'unconfirmed' }
  try {
    replayGuard.accept(opened.header, devicePublicKey, hash)
  } catch (error) {
    if (error instanceof CryptoError && error.code === 'gap') {
      return { status: 'hold', reason: 'gap' }
    }
    throw error
  }
  // Snapshots hold everyone's structs and claim nothing. A refused update still used its counter.
  if (header.kind === 'update' || header.kind === 'details-update') {
    const starting = context.startingClientIds(opened.body)
    clientIds.claim(envelopeScope(header.kind), devicePublicKey, opened.clientIds, starting)
  }
  return {
    status: 'accepted',
    envelope: opened,
    accountId,
    deviceId,
    devicePublicKey,
    role: grant.role,
    notMine: view.isNotMine(accountId, header.epoch),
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
  replayGuard.accept(opened.header, devicePublicKey, envelopeHash(envelope))
  return opened
}

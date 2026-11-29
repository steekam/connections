// A family and its tree, as the owners write it, for the membership and acceptance tests.
import { ClientIdRegistry, type ConfirmedEnvelopes, openTreeEnvelope } from '../src/acceptance'
import { ReplayGuard, chainPositionOf, envelopeHash, sealEnvelope } from '../src/envelope'
import {
  type DeviceKey,
  type Identity,
  generateDeviceKey,
  generateIdentity,
  issueDeviceCertificate,
} from '../src/identity'
import { CHAIN_START, type EnvelopeKind } from '../src/log-wire'
import {
  type LogAnchor,
  type LogHead,
  type LogReader,
  type NewLogEvent,
  createLogEntry,
  logHeadOf,
  replayMembershipLog,
} from '../src/membership'
import {
  type TreeKey,
  generateDetailsKey,
  generateTreeKey,
  keyringOf,
  rotateTreeKey,
} from '../src/tree-keys'
import { parseEnvelopeHeader } from '../src/wire'
import { bytes, verified } from './helpers'

export const TREE = 'tree-1'
export const AT = 1_795_000_000_000

export interface Person {
  accountId: string
  identity: Identity
  device: DeviceKey
  deviceId: string
  certificate: Uint8Array
}

export function person(
  accountId: string,
  deviceId = `${accountId}-phone`,
  identity = generateIdentity(),
): Person {
  const device = generateDeviceKey()
  const certificate = issueDeviceCertificate(identity, {
    accountId,
    deviceId,
    devicePublicKey: device.publicKey,
    createdAt: AT,
  })
  return { accountId, identity, device, deviceId, certificate }
}

export const card = (who: Person) => verified(who.identity, who.accountId)

// Who replays a log: the account and its identities.
export const reading = (who: Person, ...earlier: Identity[]): LogReader => ({
  accountId: who.accountId,
  identities: [who.identity, ...earlier],
})

// A tree as its owners write it.
export class Tree {
  readonly entries: Uint8Array[] = []
  keys = keyringOf(generateTreeKey(TREE))
  details = keyringOf(generateDetailsKey(TREE))
  head: LogHead | undefined

  constructor(readonly owner: Person) {}

  static async create(owner: Person): Promise<Tree> {
    const tree = new Tree(owner)
    await tree.append(owner, {
      type: 'tree-created',
      accountId: owner.accountId,
      owner: owner.identity,
      treeKey: tree.keys.current,
      detailsKey: tree.details.current,
    })
    return tree
  }

  entry(signer: Person, event: NewLogEvent, after = this.head, treeId = TREE): Uint8Array {
    return createLogEntry({
      treeId,
      after,
      deviceKey: signer.device,
      certificate: signer.certificate,
      at: AT,
      event,
    })
  }

  async append(signer: Person, event: NewLogEvent): Promise<Uint8Array> {
    const entry = this.entry(signer, event)
    this.entries.push(entry)
    this.head = await logHeadOf(entry)
    return entry
  }

  add(who: Person, role: 'viewer' | 'editor' | 'owner', details = role === 'owner') {
    return this.append(this.owner, {
      type: 'member-added',
      member: card(who),
      role,
      details,
      treeKey: this.keys.current,
      detailsKey: this.details.current,
    })
  }

  // The rotation that every removal, demotion and revocation needs. Each cutoff is given as the
  // last envelope of that stream.
  async rotate(cutoffs: { who: Person; envelope: Uint8Array }[] = [], by = this.owner) {
    const recipients = [card(this.owner)]
    this.keys = rotateTreeKey(this.keys, recipients).keyring
    this.details = rotateTreeKey(this.details, recipients).keyring
    await this.append(by, {
      type: 'key-rotated',
      treeKey: this.keys.current,
      detailsKey: this.details.current,
      cutoffs: cutoffs.map(({ who, envelope }) => ({
        devicePublicKey: who.device.publicKey,
        kind: parseEnvelopeHeader(envelope).kind,
        ...chainPositionOf(envelope),
      })),
    })
  }

  view(
    entries = this.entries,
    anchor: LogAnchor = { type: 'created-by-me' },
    me: LogReader | null = reading(this.owner),
  ) {
    // With identity changes on, as after the pilot. review3.test.ts covers the pilot rules.
    return replayMembershipLog(entries, {
      treeId: TREE,
      anchor,
      me,
      rules: { identityChange: true },
    })
  }
}

export async function code(run: () => Promise<unknown>): Promise<string> {
  try {
    await run()
  } catch (error) {
    return (error as { code: string }).code
  }
  return 'accepted'
}

export async function family() {
  const wanjiru = person('wanjiru')
  const njeri = person('njeri')
  const juma = person('juma')
  const tree = await Tree.create(wanjiru)
  await tree.add(njeri, 'editor', true)
  await tree.add(juma, 'viewer')
  return { tree, wanjiru, njeri, juma }
}

export const ALL_KINDS: readonly EnvelopeKind[] = [
  'update',
  'snapshot',
  'inbox',
  'details-update',
  'details-snapshot',
  'details-inbox',
]

// The test bodies name the client ids they start.
function startsOf(body: Uint8Array): number[] {
  const text = new TextDecoder().decode(body)
  return text.startsWith('{') ? JSON.parse(text).starts : []
}

export async function reader(tree: Tree, replayGuard = new ReplayGuard()) {
  const view = await tree.view()
  const clientIds = new ClientIdRegistry()
  return {
    view,
    replayGuard,
    clientIds,
    confirmed: undefined as ConfirmedEnvelopes | undefined,
    open(envelope: Uint8Array, author: Person, certificates = [author.certificate]) {
      return openTreeEnvelope(envelope, {
        view,
        keys: tree.keys,
        detailsKeys: tree.details,
        certificates,
        kinds: ALL_KINDS,
        replayGuard,
        clientIds,
        startingClientIds: startsOf,
        ...(this.confirmed === undefined ? {} : { confirmed: this.confirmed }),
      })
    },
    // 'accepted', the hold reason, or the error code.
    verdict(envelope: Uint8Array, author: Person): string {
      try {
        const result = this.open(envelope, author)
        return result.status === 'accepted' ? 'accepted' : result.reason
      } catch (error) {
        return (error as { code: string }).code
      }
    },
  }
}

export interface Sealing {
  kind?: EnvelopeKind
  // The previous envelope of the same stream.
  follows?: Uint8Array
  key?: TreeKey
  logHead?: LogHead
  clientIds?: number[]
  // Of those, the ids this change starts. All of them unless said otherwise.
  starts?: number[]
  text?: string
  // Replaces the test body, for example with an inbox item.
  body?: Uint8Array
}

export function envelope(tree: Tree, author: Person, options: Sealing = {}): Uint8Array {
  const kind = options.kind ?? 'update'
  const ring = kind.startsWith('details-') ? tree.details : tree.keys
  const clientIds = options.clientIds ?? []
  return sealEnvelope(options.key ?? ring.current, author.device, {
    kind,
    deviceId: author.deviceId,
    after: options.follows === undefined ? CHAIN_START : chainPositionOf(options.follows),
    authorAccountId: author.accountId,
    createdAt: AT,
    logHead: options.logHead ?? tree.head!,
    clientIds,
    stateVector: new Uint8Array(),
    body:
      options.body ??
      bytes(JSON.stringify({ starts: options.starts ?? clientIds, text: options.text })),
  })
}

export { envelopeHash }

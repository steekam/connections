// Crypto review 3: streams a rotation leaves out (H1), certificates for another member's device
// (M1), wrong identity entries (M2), the server running the readers' log rules (M3) and the guards
// whose removal no test noticed (L2).
import { beforeAll, describe, expect, test, vi } from 'vitest'
import {
  createDeviceLinkRequest,
  deviceLinkQrText,
  openDeviceLink,
  parseDeviceLinkQrText,
  sealDeviceLink,
} from '../src/device-link'
import { ReplayGuard, envelopeHash } from '../src/envelope'
import { CryptoError } from '../src/errors'
import { SecretHandle } from '../src/handles'
import {
  generateDeviceKey,
  generateIdentity,
  issueDeviceCertificate,
  sealKeyBundle,
  sign,
  signAsDevice,
  signMasterKeyRotation,
} from '../src/identity'
import { ReservedSignPurpose } from '../src/formats'
import { encodeLogBody } from '../src/log-wire'
import { type LogHead, type LogReader, logHeadOf, replayMembershipLog } from '../src/membership'
import { init } from '../src/sodium'
import {
  generateDetailsKey,
  generateTreeKey,
  keyringOf,
  rotateTreeKey,
  treeKeyCommitment,
} from '../src/tree-keys'
import { planRotation } from '../src/tree-rotation'
import { generateUserMasterKey, wrapUserMasterKey } from '../src/umk'
import { CHAIN_START, checkEnvelopePush } from '../src/log-wire'
import {
  checkDeviceRegistration,
  checkRotation,
  heldByRotation,
  masterKeyRotationMessage,
  mayCreateInvite,
  omittedStreams,
  rotationHolds,
} from '../src/server-rules'
import { derivePasskeyUnlock } from '../src/unlock'
import { checkLogAppend, logMembers } from '../src/wire'
import { errorCode, verified } from './helpers'
import {
  AT,
  type Person,
  TREE,
  Tree,
  card,
  code,
  envelope,
  family,
  person,
  reader,
  reading,
} from './tree'

beforeAll(init)

describe('a rotation that leaves out a stream is noticed (H1)', () => {
  async function omitted() {
    const context = await family()
    const { tree, wanjiru, njeri, juma } = context
    const hers = envelope(tree, njeri, { text: 'one' })
    const more = envelope(tree, njeri, { text: 'two', follows: hers })
    const early = await reader(tree)
    expect(early.verdict(hers, njeri)).toBe('accepted')
    expect(early.verdict(more, njeri)).toBe('accepted')
    await tree.append(wanjiru, { type: 'member-removed', accountId: juma.accountId })
    return { ...context, hers, more, early }
  }
  const lost = (who: Person, epoch = 1) => [
    { kind: 'update' as const, devicePublicKey: who.device.publicKey, epoch },
  ]

  test('an existing device is told', async () => {
    const { tree, njeri, early } = await omitted()
    await tree.rotate([])
    expect(early.replayGuard.conflicts(await tree.view())).toEqual(lost(njeri))
  })

  test('nothing is reported while the epoch is open, or for a stream the rotation kept', async () => {
    const { tree, njeri, more, early } = await omitted()
    expect(early.replayGuard.conflicts(early.view)).toEqual([])
    await tree.rotate([{ who: njeri, envelope: more }])
    expect(early.replayGuard.conflicts(await tree.view())).toEqual([])
  })

  test('still told after the stream goes on in the new epoch, and after a restart', async () => {
    const { tree, njeri, more, early } = await omitted()
    await tree.rotate([])
    const after = await reader(tree, early.replayGuard)
    // A server that did not reset the head lets the author carry straight on.
    const next = envelope(tree, njeri, { text: 'three', follows: more })
    expect(after.verdict(next, njeri)).toBe('accepted')
    const restored = new ReplayGuard(JSON.parse(JSON.stringify(after.replayGuard.toJSON())))
    expect(restored.conflicts(after.view)).toEqual(lost(njeri))
  })

  test('a cutoff that stops short of what the reader holds is reported (L2)', async () => {
    const { tree, njeri, hers, early } = await omitted()
    await tree.rotate([{ who: njeri, envelope: hers }])
    expect(early.replayGuard.conflicts(await tree.view())).toEqual(lost(njeri))
  })

  test('a new device refuses the work and learns whose it was', async () => {
    const { tree, njeri, hers } = await omitted()
    await tree.rotate([])
    const fresh = await reader(tree)
    try {
      fresh.open(hers, njeri)
      expect.unreachable()
    } catch (error) {
      expect(error).toBeInstanceOf(CryptoError)
      expect(error).toMatchObject({ code: 'unauthorised', accountId: 'njeri' })
      expect(fresh.view.member((error as CryptoError).accountId!)).toBeDefined()
    }
  })

  test('the same for an envelope that is not the one the rotation recorded', async () => {
    const { tree, njeri, hers } = await omitted()
    await tree.rotate([{ who: njeri, envelope: hers }])
    const fresh = await reader(tree)
    const other = envelope(tree, njeri, { text: 'other', key: tree.keys.require(1) })
    expect(() => fresh.open(other, njeri)).toThrow(
      expect.objectContaining({ code: 'unauthorised', accountId: 'njeri' }),
    )
  })
})

describe("a member who certifies another's device cannot silence them (M1)", () => {
  const squat = (who: Person, victim: Person) =>
    issueDeviceCertificate(who.identity, {
      accountId: who.accountId,
      deviceId: victim.deviceId,
      devicePublicKey: victim.device.publicKey,
      createdAt: AT,
    })

  test.each(['viewer', 'editor'] as const)('a %s squatter, in either order', async (role) => {
    const { tree, wanjiru, njeri, juma } = await family()
    if (role === 'editor') {
      await tree.append(wanjiru, {
        type: 'role-changed',
        accountId: 'juma',
        role,
        details: false,
      })
    }
    const written = envelope(tree, njeri)
    for (const certificates of [
      [squat(juma, njeri), njeri.certificate],
      [njeri.certificate, squat(juma, njeri)],
    ]) {
      const client = await reader(tree)
      expect(client.open(written, njeri, certificates)).toMatchObject({
        status: 'accepted',
        accountId: 'njeri',
      })
    }
  })

  test("the author's own role is the one that counts", async () => {
    const { tree, wanjiru, njeri, juma } = await family()
    await tree.append(wanjiru, {
      type: 'role-changed',
      accountId: 'juma',
      role: 'editor',
      details: false,
    })
    // Juma, an editor, certifies his own device under Njeri's name; he stays the author.
    const client = await reader(tree)
    const mine = envelope(tree, juma)
    expect(client.open(mine, juma, [squat(njeri, juma), juma.certificate])).toMatchObject({
      accountId: 'juma',
    })
  })

  test('an author nobody certified the key for is refused', async () => {
    const { tree, wanjiru, njeri, juma } = await family()
    const claimed = envelope(tree, { ...njeri, accountId: wanjiru.accountId })
    const client = await reader(tree)
    expect(
      errorCode(() => client.open(claimed, njeri, [squat(juma, njeri), njeri.certificate])),
    ).toBe('wrong-context')
  })
})

// The pilot rules: what the app and the Worker run.
const pilot = (tree: Tree, me: LogReader, head: LogHead, entries = tree.entries) =>
  replayMembershipLog(entries, { treeId: TREE, anchor: { type: 'known', head }, me })

async function twoOwners() {
  const context = await family()
  const { tree, wanjiru, njeri } = context
  await tree.append(wanjiru, {
    type: 'role-changed',
    accountId: njeri.accountId,
    role: 'owner',
    details: true,
  })
  return context
}

describe('one wrong identity entry does not lock a member out (M2)', () => {
  // The scammer's "Wanjiru's new code".
  const scam = (who: Person) => card({ ...who, identity: generateIdentity() })

  test('in place, identity cannot change in the pilot: readers and server refuse it', async () => {
    const { tree, wanjiru, njeri } = await twoOwners()
    const before = tree.head!
    const entry = tree.entry(njeri, { type: 'identity-changed', identity: scam(wanjiru) })
    expect(await checkLogAppend(TREE, tree.entries, [entry])).toMatchObject({
      rejection: 'rule',
      detail: 'identity change is not available',
    })
    expect(await code(() => pilot(tree, reading(wanjiru), before))).toBe('accepted')
    await tree.append(njeri, { type: 'identity-changed', identity: scam(wanjiru) })
    await tree.rotate([], njeri)
    expect(await code(() => pilot(tree, reading(wanjiru), before))).toBe('bad-log')
  })

  // Remove and invite again, which is also how a wrong entry made that way is put right.
  async function readded(whileThere?: (tree: Tree, impostor: Person) => Uint8Array) {
    const context = await twoOwners()
    const { tree, wanjiru, njeri } = context
    const before = tree.head!
    const remove = async (cutoffs: { who: Person; envelope: Uint8Array }[] = []) => {
      await tree.append(njeri, { type: 'member-removed', accountId: wanjiru.accountId })
      await tree.rotate(cutoffs, njeri)
    }
    const add = (member: ReturnType<typeof card>) =>
      tree.append(njeri, {
        type: 'member-added',
        member,
        role: 'owner',
        details: true,
        treeKey: tree.keys.current,
        detailsKey: tree.details.current,
      })
    const impostor = person(wanjiru.accountId, 'impostor-phone')
    await remove()
    await add(card(impostor))
    const written = whileThere?.(tree, impostor)
    return { ...context, before, remove, add, impostor, written }
  }

  test('refused while the wrong keys stand, open again once they are replaced', async () => {
    const { tree, wanjiru, before, remove, add } = await readded()
    expect(await code(() => pilot(tree, reading(wanjiru), before))).toBe('mismatch')
    await remove()
    await add(card(wanjiru))
    const view = await pilot(tree, reading(wanjiru), before)
    expect(view.member(wanjiru.accountId)!.identity.sameKeys(wanjiru.identity)).toBe(true)
    expect(view.foreignKeyRecords()).toMatchObject([{ byAccountId: 'njeri' }])
  })

  test("what was written under the wrong keys is not shown as the reader's own", async () => {
    const { tree, wanjiru, before, remove, add, njeri, impostor, written } = await readded(
      (tree, impostor) => envelope(tree, impostor),
    )
    const epoch = (await pilot(tree, reading(njeri), before)).epoch
    await remove([{ who: impostor, envelope: written! }])
    await add(card(wanjiru))
    const client = await reader(tree)
    expect(client.open(written!, impostor)).toMatchObject({ status: 'accepted', notMine: true })
    const now = envelope(tree, wanjiru)
    expect(client.open(now, wanjiru)).toMatchObject({ status: 'accepted', notMine: false })
    const mine = await pilot(tree, reading(wanjiru), before)
    expect(mine.isNotMine(wanjiru.accountId, epoch)).toBe(true)
    expect(mine.isNotMine(njeri.accountId, epoch)).toBe(false)
    expect(mine.isNotMine(wanjiru.accountId, 1)).toBe(false)
    expect(mine.isNotMine(wanjiru.accountId, mine.epoch)).toBe(false)
    const theirs = await pilot(tree, reading(njeri), before)
    expect(theirs.isNotMine(wanjiru.accountId, epoch)).toBe(false)
  })

  test("a tree made up under the reader's account id is still not theirs", async () => {
    const wanjiru = person('wanjiru')
    // The server's "wanjiru" creates a tree, then has another owner put the real keys in.
    const forged = person('wanjiru')
    const mallory = person('mallory')
    const tree = await Tree.create(forged)
    await tree.add(mallory, 'owner')
    await tree.append(mallory, { type: 'member-removed', accountId: 'wanjiru' })
    await tree.rotate([], mallory)
    await tree.append(mallory, {
      type: 'member-added',
      member: card(wanjiru),
      role: 'owner',
      details: true,
      treeKey: tree.keys.current,
      detailsKey: tree.details.current,
    })
    const read = () =>
      replayMembershipLog(tree.entries, {
        treeId: TREE,
        anchor: { type: 'created-by-me' },
        me: reading(wanjiru),
      })
    expect(await code(read)).toBe('fork')
  })
})

describe('the server stores nothing a reader would refuse (M3)', () => {
  const append = (tree: Tree, entries: Uint8Array[]) => checkLogAppend(TREE, tree.entries, entries)
  const addNjeri = async (tree: Tree, njeri: Person) =>
    tree.entry(tree.owner, {
      type: 'member-added',
      member: card(njeri),
      role: 'editor',
      details: true,
      treeKey: tree.keys.current,
      detailsKey: tree.details.current,
    })

  test('adding someone twice is refused', async () => {
    const { tree, njeri } = await family()
    const again = await addNjeri(tree, njeri)
    expect(await append(tree, [again])).toEqual({ rejection: 'rule', detail: 'already a member' })
    expect(await code(() => tree.view([...tree.entries, again]))).toBe('bad-log')
    expect([...logMembers(tree.entries).keys()]).toEqual(['wanjiru', 'njeri', 'juma'])
  })

  test('a whole request is checked, and nothing in it relies on a later request', async () => {
    const { tree, wanjiru, juma } = await family()
    const removal = tree.entry(wanjiru, { type: 'member-removed', accountId: juma.accountId })
    expect(await append(tree, [removal])).toEqual({
      rejection: 'rule',
      detail: 'a removal without its key rotation',
    })
    const head = await logHeadOf(removal)
    const rotation = tree.entry(
      wanjiru,
      {
        type: 'key-rotated',
        treeKey: generateTreeKey(TREE, 2),
        detailsKey: generateDetailsKey(TREE, 2),
        cutoffs: [],
      },
      head,
    )
    const batch = await append(tree, [removal, rotation])
    expect(batch).toHaveProperty('verify')
    expect('verify' in batch && batch.verify).toHaveLength(4)
    // The second removal of the same person breaks the batch.
    const twice = tree.entry(wanjiru, { type: 'member-removed', accountId: juma.accountId }, head)
    expect(await append(tree, [removal, twice])).toMatchObject({ detail: 'not a member' })
  })

  test('so is a wrong epoch and a change without effect', async () => {
    const { tree, wanjiru } = await family()
    const same = tree.entry(wanjiru, {
      type: 'role-changed',
      accountId: 'juma',
      role: 'viewer',
      details: false,
    })
    expect(await append(tree, [same])).toMatchObject({ detail: 'no change' })
    const skipped = tree.entry(wanjiru, {
      type: 'key-rotated',
      treeKey: generateTreeKey(TREE, 3),
      detailsKey: generateDetailsKey(TREE, 3),
      cutoffs: [],
    })
    expect(await append(tree, [skipped])).toMatchObject({ detail: 'epochs are consecutive' })
  })
})

describe('the server accepts no rotation that silently leaves work behind (H1)', () => {
  const head = (n: number, counter = 2, kind: 'update' | 'inbox' = 'update') => ({
    devicePublicKey: new Uint8Array(32).fill(n),
    kind,
    counter,
    hash: new Uint8Array(32).fill(counter),
  })
  const heads = [head(1), head(2), head(1, 3, 'inbox')]
  const stored = {
    lastSeq: 7,
    epoch: 1,
    heads,
    envelopeAt: (_key: Uint8Array, _kind: string, counter: number) => ({
      epoch: 1,
      hash: new Uint8Array(32).fill(counter),
    }),
  }
  const check = (cutoffs: ReturnType<typeof head>[], dropped: ReturnType<typeof head>[] = []) =>
    checkRotation({ seenSeq: 7, cutoffs, dropped }, stored)

  test('every stream of the closing epoch needs a cutoff at its end', () => {
    expect(check(heads)).toBeUndefined()
    expect(check(heads.slice(1))).toBe('omitted-stream')
    expect(check(heads.slice(0, 2))).toBe('omitted-stream')
    // Cut short: the last envelope would be refused by every reader.
    expect(check([head(1, 1), head(2), head(1, 3, 'inbox')])).toBe('omitted-stream')
  })

  test('or the owner names it as dropped', () => {
    expect(check(heads.slice(1), [head(1)])).toBeUndefined()
    expect(check([head(1, 1), head(2), head(1, 3, 'inbox')], [head(1)])).toBeUndefined()
    // Naming one kind drops that kind alone.
    expect(check(heads.slice(0, 2), [head(1)])).toBe('omitted-stream')
    expect(omittedStreams({ cutoffs: [head(2)], dropped: [] }, heads)).toMatchObject([
      { kind: 'update' },
      { kind: 'inbox' },
    ])
  })
})

describe('a member being removed cannot delay their removal (L4)', () => {
  test('whoever a rotation takes something from is held', async () => {
    const { tree, wanjiru, njeri, juma } = await family()
    const entries = [
      tree.entry(wanjiru, { type: 'member-removed', accountId: 'juma' }),
      tree.entry(wanjiru, {
        type: 'device-revoked',
        accountId: 'njeri',
        deviceId: njeri.deviceId,
        devicePublicKey: njeri.device.publicKey,
      }),
    ]
    const holds = rotationHolds(entries)
    const held = (who: Person) =>
      heldByRotation(holds, { accountId: who.accountId, devicePublicKey: who.device.publicKey })
    expect([held(juma), held(njeri), held(wanjiru)]).toEqual([true, true, false])
    // Njeri's other devices go on writing.
    expect(held(person('njeri', 'tablet', njeri.identity))).toBe(false)
    const demoted = tree.entry(wanjiru, {
      type: 'role-changed',
      accountId: 'njeri',
      role: 'viewer',
      details: false,
    })
    expect(rotationHolds([demoted]).accountIds).toEqual(['njeri'])
  })

  test('and their push is refused while held', () => {
    const expected = {
      treeId: TREE,
      sessionDeviceId: 'phone',
      deviceRevoked: false,
      role: 'editor' as const,
      details: false,
      currentEpoch: 1,
      last: CHAIN_START,
      rotating: false,
      certified: true,
    }
    const header = {
      kind: 'update' as const,
      streamId: TREE,
      deviceId: 'phone',
      epoch: 1,
      counter: 1,
      prevHash: new Uint8Array(32),
    }
    expect(checkEnvelopePush(header, { ...expected, held: false })).toBeUndefined()
    expect(checkEnvelopePush(header, { ...expected, held: true })).toBe('held')
  })
})

describe("nobody registers or certifies another account's device (M1)", () => {
  const key = new Uint8Array(32).fill(1)
  const mine = { accountId: 'njeri', deviceId: 'phone', devicePublicKey: key, revoked: false }
  const certificate = { accountId: 'njeri', deviceId: 'phone', devicePublicKey: key }
  const none = { byId: undefined, byKey: undefined }
  const check = (
    action: 'enrol' | 'certify',
    registered: Parameters<typeof checkDeviceRegistration>[2],
    change: Partial<typeof certificate> = {},
    sessionAccountId = 'njeri',
  ) =>
    checkDeviceRegistration(
      action,
      { sessionAccountId, certificate: { ...certificate, ...change } },
      registered,
    )

  test('a new device, and the same one again', () => {
    expect(check('enrol', none)).toBeUndefined()
    expect(check('enrol', { byId: mine, byKey: mine })).toBeUndefined()
    expect(check('certify', { byId: mine, byKey: mine })).toBeUndefined()
    expect(check('certify', none)).toBe('unknown-device')
  })

  test("another account's device, id or key", () => {
    // Juma certifies Njeri's device under Juma's own account.
    const squat = { accountId: 'juma' }
    expect(check('certify', { byId: mine, byKey: mine }, squat, 'juma')).toBe('key-taken')
    expect(check('enrol', { byId: undefined, byKey: mine }, squat, 'juma')).toBe('key-taken')
    expect(check('enrol', { byId: mine, byKey: undefined }, squat, 'juma')).toBe('device-taken')
    expect(check('certify', { byId: mine, byKey: mine }, {}, 'juma')).toBe('not-your-account')
    // The same key again under a new id.
    expect(check('enrol', { byId: undefined, byKey: mine }, { deviceId: 'tablet' })).toBe(
      'key-taken',
    )
    const other = { devicePublicKey: new Uint8Array(32).fill(2) }
    expect(check('enrol', { byId: mine, byKey: undefined }, other)).toBe('device-taken')
    const revoked = { ...mine, revoked: true }
    expect(check('enrol', { byId: revoked, byKey: revoked })).toBe('revoked')
  })
})

describe('only owners invite in the pilot', () => {
  test.each([
    ['owner', true],
    ['editor', false],
    ['viewer', false],
  ] as const)('%s', (role, allowed) => {
    expect(mayCreateInvite(role)).toBe(allowed)
  })
})

describe('a master key rotation is signed over all of it (M5)', () => {
  const request = {
    keyBundleVer: 2,
    keyBundle: new Uint8Array(100).fill(1),
    signPk: new Uint8Array(32).fill(2),
    boxPk: new Uint8Array(32).fill(3),
    deviceCertificate: new Uint8Array(160).fill(4),
    password: {
      kdfSalt: new Uint8Array(16).fill(5),
      kdfOpslimit: 3,
      kdfMemlimit: 64 * 1024 * 1024,
      authKey: new Uint8Array(32).fill(6),
      wrappedUmk: new Uint8Array(72).fill(7),
    },
    passkeys: [{ credentialId: new Uint8Array(16).fill(8), wrappedUmk: new Uint8Array(72) }],
    recoveryKit: {
      kitId: new Uint8Array(16).fill(9),
      authKey: new Uint8Array(32),
      wrappedUmk: new Uint8Array(72),
    },
  }

  // As the Worker verifies it.
  async function verifies(publicKey: Uint8Array, message: Uint8Array, signature: Uint8Array) {
    const key = await crypto.subtle.importKey('raw', publicKey.slice(), 'Ed25519', false, [
      'verify',
    ])
    return crypto.subtle.verify('Ed25519', key, signature.slice(), message.slice())
  }

  test('by the identity the account has, and nothing in it can be changed', async () => {
    const identity = generateIdentity()
    const signature = signMasterKeyRotation(identity, 'njeri', request)
    const holds = (accountId: string, changed: typeof request) =>
      verifies(identity.signPublicKey, masterKeyRotationMessage(accountId, changed), signature)
    expect(await holds('njeri', request)).toBe(true)
    expect(await holds('juma', request)).toBe(false)
    const other = new Uint8Array(72).fill(10)
    const changes: Partial<typeof request>[] = [
      { keyBundleVer: 3 },
      { keyBundle: other },
      { signPk: other.slice(0, 32) },
      { boxPk: other.slice(0, 32) },
      { deviceCertificate: other },
      { password: { ...request.password, authKey: other.slice(0, 32) } },
      { password: { ...request.password, kdfOpslimit: 4 } },
      { passkeys: [] },
      { passkeys: [{ ...request.passkeys[0]!, wrappedUmk: other }] },
      { recoveryKit: { ...request.recoveryKit, wrappedUmk: other } },
    ]
    for (const change of changes)
      expect(await holds('njeri', { ...request, ...change })).toBe(false)
  })

  test('no device key signs it', () => {
    expect(
      errorCode(() => sign(generateDeviceKey(), 'master-key-rotation', new Uint8Array(1))),
    ).toBe('invalid-argument')
  })
})

describe('guards that had no test (L2)', () => {
  test('a snapshot start covers only a stream with no position yet', async () => {
    const { tree, njeri } = await family()
    const first = envelope(tree, njeri, { text: 'one' })
    const second = envelope(tree, njeri, { text: 'two', follows: first })
    const third = envelope(tree, njeri, { text: 'three', follows: second })
    const client = await reader(tree)
    client.replayGuard.startFromSnapshot('main')
    expect(client.verdict(first, njeri)).toBe('accepted')
    expect(client.verdict(third, njeri)).toBe('gap')
    expect(client.replayGuard.last('update', TREE, njeri.device.publicKey).hash).toEqual(
      envelopeHash(first),
    )
  })

  test('refusing a device link wipes the keys it held', async () => {
    const identity = generateIdentity()
    const umk = generateUserMasterKey()
    const keyBundle = sealKeyBundle(umk, identity, 'account-1', 1)
    const passkey = () => derivePasskeyUnlock(new Uint8Array(32).fill(1))
    const wrappedUmk = wrapUserMasterKey(passkey(), umk, 'account-1')
    const request = createDeviceLinkRequest(AT)
    const sealed = await sealDeviceLink({
      scanned: parseDeviceLinkQrText(deviceLinkQrText(request), AT),
      accountId: 'account-1',
      accountName: 'Wanjiru',
      reauthenticate: () => Promise.resolve({ unlockKey: passkey(), wrappedUmk }),
      now: () => AT,
    })
    const pending = openDeviceLink(request, sealed, { keyBundle, now: AT })
    const dispose = vi.spyOn(SecretHandle.prototype, 'dispose')
    pending.reject()
    const wiped = dispose.mock.contexts as SecretHandle[]
    expect(wiped.map((handle) => handle.kind).sort()).toEqual(['identity', 'user-master-key'])
    expect(wiped.every((handle) => handle.disposed)).toBe(true)
    dispose.mockRestore()
  })

  test('a rotation refuses keys of another epoch even when the commitment fits', async () => {
    const wanjiru = person('wanjiru')
    const tree = await Tree.create(wanjiru)
    // An owner's client records epoch 3 keys as those of epoch 2.
    const main = rotateTreeKey(
      rotateTreeKey(tree.keys, [verified(wanjiru.identity, 'wanjiru')]).keyring,
      [verified(wanjiru.identity, 'wanjiru')],
    ).keyring
    const details = keyringOf(generateDetailsKey(TREE, 3))
    const body = encodeLogBody({
      treeId: TREE,
      seq: 1,
      prevHash: tree.head!.hash,
      at: AT,
      certificate: wanjiru.certificate,
      event: {
        type: 'key-rotated',
        epoch: 2,
        cutoffs: [],
        commitment: treeKeyCommitment(main.current),
        detailsCommitment: treeKeyCommitment(details.current),
      },
    })
    const entry = new Uint8Array([
      ...body,
      ...signAsDevice(wanjiru.device, ReservedSignPurpose.membership, body),
    ])
    const view = await tree.view([...tree.entries, entry])
    const plan = () =>
      planRotation({
        view,
        keys: main,
        detailsKeys: details,
        changes: [],
        replayGuard: new ReplayGuard(),
        signer: { deviceKey: wanjiru.device, certificate: wanjiru.certificate },
        at: AT,
      })
    expect(await code(plan)).toBe('stale')
  })

  test("a rotation refuses a new certificate that is not the signer's", async () => {
    const { tree, wanjiru, njeri } = await family()
    const view = await tree.view()
    const plan = () =>
      planRotation({
        view,
        keys: tree.keys,
        detailsKeys: tree.details,
        changes: [
          {
            type: 'own-identity-changed',
            identity: njeri.identity,
            certificate: njeri.certificate,
          },
        ],
        replayGuard: new ReplayGuard(),
        signer: { deviceKey: wanjiru.device, certificate: wanjiru.certificate },
        at: AT,
      })
    expect(await code(plan)).toBe('wrong-context')
  })
})

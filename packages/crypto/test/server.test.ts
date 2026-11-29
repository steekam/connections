// Crypto review 2, before WP-09: what the sync server checks on a log append (F4) and on a push to
// the vault. The push, rotation and pruning rules are in membership.test.ts and chain.test.ts.
import { beforeAll, describe, expect, test } from 'vitest'
import { generateIdentity, issueDeviceCertificate } from '../src/identity'
import { CHAIN_START } from '../src/log-wire'
import { init } from '../src/sodium'
import { checkLogAppend, checkVaultPush, logMembers } from '../src/wire'
import { AT, type Person, TREE, Tree, family, person } from './tree'

beforeAll(init)

// What the Worker does with the result: WebCrypto only.
// With identity changes on, as after the pilot; review3.test.ts covers the pilot rules.
async function append(entries: readonly Uint8Array[], entry: Uint8Array, treeId = TREE) {
  const result = await checkLogAppend(treeId, entries, [entry], { identityChange: true })
  if ('rejection' in result) return result.rejection
  for (const { publicKey, message, signature } of result.verify) {
    const key = await crypto.subtle.importKey('raw', publicKey.slice(), 'Ed25519', false, [
      'verify',
    ])
    const ok = await crypto.subtle.verify('Ed25519', key, signature.slice(), message.slice())
    if (!ok) return 'bad-signature'
  }
  return 'accepted'
}

const add = (tree: Tree, signer: Person, after = tree.head) =>
  tree.entry(
    signer,
    { type: 'role-changed', accountId: 'juma', role: 'editor', details: false },
    after,
  )

describe('appending to the membership log', () => {
  test('every entry of a real log passes', async () => {
    const { tree } = await family()
    for (const [index, entry] of tree.entries.entries()) {
      expect(await append(tree.entries.slice(0, index), entry)).toBe('accepted')
    }
    expect([...logMembers(tree.entries).keys()]).toEqual(['wanjiru', 'njeri', 'juma'])
  })

  test('refuses the wrong tree, position, signer and signature', async () => {
    const { tree, wanjiru, njeri } = await family()
    const entry = add(tree, wanjiru)
    expect(await append(tree.entries, entry)).toBe('accepted')
    expect(await append(tree.entries, entry, 'tree-2')).toBe('wrong-stream')
    expect(await append(tree.entries.slice(0, 2), entry)).toBe('position')
    const elsewhere = add(tree, wanjiru, { seq: 2, hash: new Uint8Array(32) })
    expect(await append(tree.entries, elsewhere)).toBe('position')
    expect(await append(tree.entries, add(tree, njeri))).toBe('not-an-owner')
    expect(await append(tree.entries, add(tree, person('stranger')))).toBe('not-an-owner')
    // A device of the server's under the owner's account id.
    expect(await append(tree.entries, add(tree, person('wanjiru')))).toBe('bad-signature')
  })

  test('an owner records their new identity with the old certificate (review 2, F4)', async () => {
    const { tree, wanjiru } = await family()
    const identity = generateIdentity()
    const moved: Person = {
      ...wanjiru,
      identity,
      certificate: issueDeviceCertificate(identity, {
        accountId: 'wanjiru',
        deviceId: wanjiru.deviceId,
        devicePublicKey: wanjiru.device.publicKey,
        createdAt: AT + 1,
      }),
    }
    // The account already has the new keys; the log does not.
    expect(await append(tree.entries, add(tree, moved))).toBe('bad-signature')
    const change = tree.entry(wanjiru, {
      type: 'identity-changed',
      accountId: 'wanjiru',
      own: identity,
    })
    // It needs its rotation in the same request.
    expect(await append(tree.entries, change)).toBe('rule')
    const withRotation = await checkLogAppend(TREE, tree.entries, [change], {
      identityChange: true,
    })
    expect(withRotation).toMatchObject({ detail: 'a removal without its key rotation' })
    await tree.append(wanjiru, { type: 'identity-changed', accountId: 'wanjiru', own: identity })
    expect(logMembers(tree.entries).get('wanjiru')!.signPublicKey).toEqual(identity.signPublicKey)
    await tree.rotate([], moved)
    expect(await append(tree.entries, add(tree, wanjiru))).toBe('bad-signature')
    expect(await append(tree.entries, add(tree, moved))).toBe('accepted')
  })

  test('a revoked device appends nothing', async () => {
    const { tree, wanjiru, njeri } = await family()
    await tree.append(wanjiru, {
      type: 'role-changed',
      accountId: 'njeri',
      role: 'owner',
      details: true,
    })
    await tree.append(wanjiru, {
      type: 'device-revoked',
      accountId: 'njeri',
      deviceId: njeri.deviceId,
      devicePublicKey: njeri.device.publicKey,
    })
    await tree.rotate()
    expect(await append(tree.entries, add(tree, njeri))).toBe('revoked')
    expect(await append(tree.entries, add(tree, person('njeri', 'new', njeri.identity)))).toBe(
      'accepted',
    )
  })
})

describe('a push to the vault', () => {
  const header = {
    kind: 'vault' as const,
    streamId: 'wanjiru',
    deviceId: 'd1',
    counter: 1,
    prevHash: new Uint8Array(32),
  }
  const expected = {
    accountId: 'wanjiru',
    sessionDeviceId: 'd1',
    deviceRevoked: false,
    last: CHAIN_START,
  }

  test.each([
    [{}, {}, undefined],
    [{ streamId: 'njeri' }, {}, 'wrong-stream'],
    [{ kind: 'update' as const }, {}, 'wrong-stream'],
    [{ deviceId: 'd2' }, {}, 'wrong-device'],
    [{}, { deviceRevoked: true }, 'revoked'],
    [{ counter: 2 }, {}, 'counter'],
    [{ prevHash: new Uint8Array(32).fill(1) }, {}, 'chain'],
  ])('%j %j', (head, state, rejection) => {
    expect(checkVaultPush({ ...header, ...head }, { ...expected, ...state })).toBe(rejection)
  })
})

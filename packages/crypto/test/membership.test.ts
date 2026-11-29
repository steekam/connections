// The membership log (crypto review H4) and the envelope acceptance rules (H5, M6).
import { beforeAll, describe, expect, test } from 'vitest'
import { ClientIdRegistry, openTreeEnvelope, openVaultEnvelope } from '../src/acceptance'
import { ReplayGuard, sealEnvelope } from '../src/envelope'
import { generateDeviceKey, generateIdentity, signAsDevice } from '../src/identity'
import { createInvite, openInvitePayload, parseInviteFragment, unlockInvite } from '../src/invite'
import {
  CHAIN_START,
  type EnvelopeKind,
  checkEnvelopePush,
  encodeLogBody,
  logEntryHash,
  mayWrite,
  parseLogEntry,
} from '../src/log-wire'
import {
  type LogAnchor,
  type LogHead,
  type NewLogEvent,
  logHeadOf,
  replayMembershipLog,
} from '../src/membership'
import { init } from '../src/sodium'
import {
  type TreeKey,
  generateDetailsKey,
  generateTreeKey,
  unwrapTreeKey,
  wrapTreeKey,
} from '../src/tree-keys'
import { deriveVaultKey, generateUserMasterKey } from '../src/umk'
import { bytes, errorCode, flipBit, verified } from './helpers'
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

describe('membership log', () => {
  test('says who belongs, with what rights and which keys', async () => {
    const { tree, wanjiru, njeri, juma } = await family()
    const view = await tree.view()
    expect(view.epoch).toBe(1)
    expect(view.head.seq).toBe(2)
    expect(view.members().map((m) => [m.accountId, m.role, m.details])).toEqual([
      ['wanjiru', 'owner', true],
      ['njeri', 'editor', true],
      ['juma', 'viewer', false],
    ])
    expect(view.recipients('main').map((r) => r.accountId)).toEqual(['wanjiru', 'njeri', 'juma'])
    expect(view.recipients('details').map((r) => r.accountId)).toEqual(['wanjiru', 'njeri'])
    const member = view.member(njeri.accountId)!
    expect(member.identity.source).toBe('membership-log')
    expect(member.identity.sameKeys(njeri.identity)).toBe(true)

    // Editing what a getter returns changes nothing.
    view.commitment(1, 'main')!.fill(0)
    view.grant('juma', 1)!.signPublicKey.fill(0)
    view.hashAt(0)!.fill(0)
    expect(view.commitment(1, 'main')).toEqual((await tree.view()).commitment(1, 'main'))
    expect(view.grant('juma', 1)!.signPublicKey).toEqual(juma.identity.signPublicKey)
    expect(view.hashAt(0)).toEqual((await tree.view()).hashAt(0))

    // The commitment in the log is what a member checks the key they were sent against.
    const wrapped = wrapTreeKey(tree.keys.current, view.member('juma')!.identity)
    const expected = { treeId: TREE, epoch: 1, commitment: view.commitment(1, 'main')! }
    expect(unwrapTreeKey(juma.identity, wrapped, expected).epoch).toBe(1)
    const planted = wrapTreeKey(generateTreeKey(TREE), view.member('juma')!.identity)
    expect(errorCode(() => unwrapTreeKey(juma.identity, planted, expected))).toBe('wrong-context')
    expect(wanjiru.accountId).toBe('wanjiru')
  })

  test('a server cannot alter any byte of any entry', async () => {
    const { tree } = await family()
    for (const [index, entry] of tree.entries.entries()) {
      for (let byte = 0; byte < entry.length; byte++) {
        const entries = tree.entries.with(index, flipBit(entry, byte * 8 + (byte % 8)))
        expect(await code(() => tree.view(entries))).not.toBe('accepted')
      }
    }
  })

  test('entries cannot be reordered, dropped, repeated or taken from another tree', async () => {
    const { tree, njeri } = await family()
    const [first, second, third] = tree.entries as [Uint8Array, Uint8Array, Uint8Array]
    for (const entries of [
      [],
      [second, third],
      [first, third],
      [first, third, second],
      [first, second, second, third],
      [second, first, third],
    ]) {
      expect(await code(() => tree.view(entries))).toBe('bad-log')
    }
    // The same owner's other tree.
    const other = tree.entry(
      tree.owner,
      { type: 'role-changed', accountId: njeri.accountId, role: 'owner', details: true },
      tree.head,
      'tree-2',
    )
    expect(await code(() => tree.view([...tree.entries, other]))).toBe('bad-log')
  })

  // Same sequence number, properly signed, but written after another entry.
  test('an entry cannot be moved between two histories', async () => {
    const { tree, njeri, juma } = await family()
    const fork = tree.entry(
      tree.owner,
      { type: 'role-changed', accountId: njeri.accountId, role: 'owner', details: true },
      await logHeadOf(tree.entries[1]!),
    )
    const afterFork = tree.entry(
      tree.owner,
      { type: 'role-changed', accountId: juma.accountId, role: 'editor', details: false },
      { seq: 2, hash: await logEntryHash(fork) },
    )
    expect(parseLogEntry(afterFork).seq).toBe(tree.entries.length)
    expect(await code(() => tree.view([...tree.entries, afterFork]))).toBe('bad-log')
  })

  test('only an owner may write, with a certificate under the identity the log records', async () => {
    const { tree, njeri, juma } = await family()
    const promote: NewLogEvent = {
      type: 'role-changed',
      accountId: juma.accountId,
      role: 'editor',
      details: false,
    }
    const attempt = (signer: Person) =>
      code(() => tree.view([...tree.entries, tree.entry(signer, promote)]))
    expect(await attempt(tree.owner)).toBe('accepted')
    expect(await attempt(njeri)).toBe('bad-log')
    expect(await attempt(person('stranger'))).toBe('bad-log')
    // A server's own key under the owner's account id.
    expect(await attempt(person('wanjiru'))).toBe('bad-signature')
    // The right certificate, signed by another device key.
    expect(await attempt({ ...tree.owner, device: generateDeviceKey() })).toBe('bad-signature')
  })

  test('every removal and demotion needs its key rotation', async () => {
    const { tree, njeri, juma } = await family()
    await tree.add(person('asha'), 'viewer')
    const newcomer = person('kamau')
    const reductions: NewLogEvent[] = [
      { type: 'member-removed', accountId: juma.accountId },
      { type: 'role-changed', accountId: njeri.accountId, role: 'viewer', details: true },
      { type: 'role-changed', accountId: njeri.accountId, role: 'editor', details: false },
      {
        type: 'device-revoked',
        accountId: njeri.accountId,
        deviceId: njeri.deviceId,
        devicePublicKey: njeri.device.publicKey,
      },
      { type: 'identity-changed', identity: verified(generateIdentity(), juma.accountId) },
    ]
    const rotation = (after: LogHead) =>
      tree.entry(
        tree.owner,
        {
          type: 'key-rotated',
          treeKey: generateTreeKey(TREE, 2),
          detailsKey: generateDetailsKey(TREE, 2),
          cutoffs: [],
        },
        after,
      )
    const add: NewLogEvent = {
      type: 'member-added',
      member: card(newcomer),
      role: 'viewer',
      details: false,
      treeKey: tree.keys.current,
      detailsKey: tree.details.current,
    }
    for (const event of reductions) {
      // A promotion of someone the reduction does not touch.
      const promote: NewLogEvent = {
        type: 'role-changed',
        accountId: 'asha',
        role: 'editor',
        details: false,
      }
      const entry = tree.entry(tree.owner, event)
      // Cut off before the rotation: incomplete, not a smaller log.
      expect(await code(() => tree.view([...tree.entries, entry]))).toBe('bad-log')
      // With the rotation straight after, it is complete.
      const after = await logHeadOf(entry)
      expect(await code(() => tree.view([...tree.entries, entry, rotation(after)]))).toBe(
        'accepted',
      )
      // Nothing may be added or promoted in between, even though the rotation then follows.
      for (const early of [add, promote]) {
        const slipped = tree.entry(tree.owner, early, after)
        const then = rotation(await logHeadOf(slipped))
        expect(await code(() => tree.view([...tree.entries, entry, slipped, then]))).toBe('bad-log')
      }
    }
  })

  // The hash chain alone would accept this entry: only the sequence number is wrong.
  test('an entry that skips a sequence number is refused', async () => {
    const { tree } = await family()
    const skipped = tree.entry(
      tree.owner,
      { type: 'role-changed', accountId: 'juma', role: 'editor', details: false },
      { seq: tree.head!.seq + 1, hash: tree.head!.hash },
    )
    expect(parseLogEntry(skipped).seq).toBe(tree.entries.length + 1)
    expect(await code(() => tree.view([...tree.entries, skipped]))).toBe('bad-log')
  })

  test('refuses changes that break the rules', async () => {
    const { tree, wanjiru, njeri, juma } = await family()
    // A second owner, who stays one whatever the first does to themselves, signs the rotation.
    const asha = person('asha')
    await tree.add(asha, 'owner')
    const attempt = async (event: NewLogEvent) =>
      code(async () => {
        const entry = tree.entry(tree.owner, event)
        const rotation = tree.entry(
          asha,
          {
            type: 'key-rotated',
            treeKey: generateTreeKey(TREE, 2),
            detailsKey: generateDetailsKey(TREE, 2),
            cutoffs: [],
          },
          await logHeadOf(entry),
        )
        return tree.view([...tree.entries, entry, rotation])
      })
    const base = { treeKey: tree.keys.current, detailsKey: tree.details.current }
    // The same shape of change is fine when it is not about the signer.
    expect(await attempt({ type: 'member-removed', accountId: asha.accountId })).toBe('bad-log')
    expect(await attempt({ type: 'member-removed', accountId: juma.accountId })).toBe('accepted')
    for (const event of [
      // An owner cannot remove or demote themselves; another owner must.
      { type: 'member-removed', accountId: wanjiru.accountId },
      { type: 'role-changed', accountId: wanjiru.accountId, role: 'viewer', details: false },
      { type: 'member-removed', accountId: 'nobody' },
      { type: 'role-changed', accountId: juma.accountId, role: 'viewer', details: false },
      // Owners hold the details key.
      { type: 'role-changed', accountId: njeri.accountId, role: 'owner', details: false },
      { type: 'member-added', member: card(juma), role: 'editor', details: false, ...base },
      {
        type: 'member-added',
        member: card(person('kamau')),
        role: 'viewer',
        details: false,
        treeKey: generateTreeKey(TREE),
        detailsKey: tree.details.current,
      },
      {
        type: 'device-revoked',
        accountId: wanjiru.accountId,
        deviceId: wanjiru.deviceId,
        devicePublicKey: wanjiru.device.publicKey,
      },
      {
        type: 'key-rotated',
        treeKey: generateTreeKey(TREE, 3),
        detailsKey: generateDetailsKey(TREE, 3),
        cutoffs: [],
      },
    ] satisfies NewLogEvent[]) {
      expect(await attempt(event), event.type).toBe('bad-log')
    }
  })

  test('entries are built only from matching keys and verified identities', async () => {
    const { tree, juma } = await family()
    const event = (treeKey: TreeKey, detailsKey: TreeKey): NewLogEvent => ({
      type: 'key-rotated',
      treeKey,
      detailsKey,
      cutoffs: [],
    })
    for (const bad of [
      event(generateTreeKey('tree-2', 2), generateDetailsKey(TREE, 2)),
      event(generateTreeKey(TREE, 2), generateTreeKey(TREE, 2)),
      event(generateTreeKey(TREE, 2), generateDetailsKey(TREE, 3)),
    ]) {
      expect(errorCode(() => tree.entry(tree.owner, bad))).toBe('invalid-argument')
    }
    const fromServer = { accountId: 'x', ...juma.identity } as never
    expect(
      errorCode(() => tree.entry(tree.owner, { type: 'identity-changed', identity: fromServer })),
    ).toBe('invalid-argument')
  })

  test('a revoked device cannot sign, and a new identity needs a new certificate', async () => {
    const { tree, wanjiru, njeri } = await family()
    await tree.append(wanjiru, {
      type: 'role-changed',
      accountId: njeri.accountId,
      role: 'owner',
      details: true,
    })
    const note: NewLogEvent = {
      type: 'role-changed',
      accountId: 'juma',
      role: 'editor',
      details: false,
    }
    // Njeri loses a phone: the other owner revokes it.
    await tree.append(wanjiru, {
      type: 'device-revoked',
      accountId: njeri.accountId,
      deviceId: njeri.deviceId,
      devicePublicKey: njeri.device.publicKey,
    })
    await tree.rotate()
    expect(await code(() => tree.view([...tree.entries, tree.entry(njeri, note)]))).toBe('bad-log')
    // A new phone of the same account may.
    const newPhone = person('njeri', 'njeri-new', njeri.identity)
    expect(await code(() => tree.view([...tree.entries, tree.entry(newPhone, note)]))).toBe(
      'accepted',
    )

    // Njeri's identity is replaced: certificates under the old one stop working.
    const fresh = generateIdentity()
    await tree.append(wanjiru, { type: 'identity-changed', identity: verified(fresh, 'njeri') })
    await tree.rotate()
    expect(await code(() => tree.view([...tree.entries, tree.entry(newPhone, note)]))).toBe(
      'bad-signature',
    )
    const recertified = person('njeri', 'njeri-newer', fresh)
    expect(await code(() => tree.view([...tree.entries, tree.entry(recertified, note)]))).toBe(
      'accepted',
    )
    const view = await tree.view()
    expect(view.member('njeri')!.identity.sameKeys(fresh)).toBe(true)
    // History keeps the identity in force at the time.
    expect(view.grant('njeri', 1)!.signPublicKey).toEqual(njeri.identity.signPublicKey)
    expect(view.grant('njeri', 3)!.signPublicKey).toEqual(fresh.signPublicKey)
  })

  test('is only believed with a reason to: a known head', async () => {
    const { tree, njeri } = await family()
    const view = await tree.view()
    const known: LogAnchor = { type: 'known', head: view.head }
    expect(await code(() => tree.view(tree.entries, known))).toBe('accepted')
    // A server hides the newest entry, or serves another history of the same length.
    expect(await code(() => tree.view(tree.entries.slice(0, 2), known))).toBe('fork')
    const other = tree.entry(
      tree.owner,
      { type: 'role-changed', accountId: njeri.accountId, role: 'owner', details: true },
      await logHeadOf(tree.entries[1]!),
    )
    expect(await code(() => tree.view([...tree.entries.slice(0, 2), other], known))).toBe('fork')
    await tree.add(person('kamau'), 'viewer')
    expect(await code(() => tree.view(tree.entries, known))).toBe('accepted')
  })

  test('the creator rejects a tree the server made under their account', async () => {
    const { tree, wanjiru } = await family()
    const forged = await Tree.create(person('wanjiru'))
    expect(await code(() => tree.view(forged.entries))).toBe('mismatch')
    // The server's own tree, with the real creator's keys added as an owner.
    const planted = await Tree.create(person('server'))
    await planted.add(wanjiru, 'owner')
    expect(await code(() => tree.view(planted.entries))).toBe('fork')
    // After the first read the creator also holds a head, which an older prefix lacks (F12).
    const anchor: LogAnchor = { type: 'created-by-me', head: tree.head! }
    expect(await code(() => tree.view(tree.entries, anchor))).toBe('accepted')
    expect(await code(() => tree.view(tree.entries.slice(0, 2), anchor))).toBe('fork')
  })

  // Crypto review H4: a newcomer has no history to compare with.
  test('a newcomer accepts only a log that holds the head they were sent and then adds them', async () => {
    const { tree, wanjiru } = await family()
    const newcomer = person('kamau')
    const invite = await createInvite({
      inviteId: 'invite-1',
      mode: 'join',
      role: 'viewer',
      inviter: wanjiru.identity,
      inviterAccountId: wanjiru.accountId,
      treeId: TREE,
      inviterName: 'Wanjiru',
      treeTitleHint: 'Kamau',
      logHead: tree.head!,
    })
    const payload = openInvitePayload(
      await unlockInvite(parseInviteFragment(invite.fragment)),
      invite.sealedPayload,
    )
    const anchor: LogAnchor = {
      type: 'invite',
      head: payload.logHead,
      inviter: { accountId: payload.inviterAccountId, signPublicKey: payload.inviterSignPublicKey },
    }
    const read = (entries: Uint8Array[], me = reading(newcomer), from: LogAnchor = anchor) =>
      code(() => replayMembershipLog(entries, { treeId: TREE, anchor: from, me }))
    // Not added yet.
    expect(await read(tree.entries)).toBe('fork')
    await tree.add(newcomer, 'viewer')
    expect(await read(tree.entries)).toBe('accepted')
    expect(
      await code(() => replayMembershipLog(tree.entries, { treeId: TREE, anchor, me: null })),
    ).toBe('invalid-argument')

    // The server's own tree, with the newcomer added by the server's keys.
    const planted = await Tree.create(person('wanjiru'))
    await planted.add(person('njeri'), 'editor')
    await planted.add(person('juma'), 'viewer')
    await planted.add(newcomer, 'viewer')
    expect(await read(planted.entries)).toBe('fork')
    // The server's tree again, now listing the real inviter's public keys as an owner, as anyone
    // can. Only the head the inviter sent tells it apart.
    const copied = await Tree.create(person('server'))
    await copied.add(wanjiru, 'owner')
    await copied.add(person('njeri'), 'editor')
    await copied.add(newcomer, 'viewer')
    expect(await read(copied.entries)).toBe('fork')
    // The same history, with keys added for the newcomer that are not theirs.
    const history = tree.entries.slice(0, -1)
    const swapped = tree.entry(
      wanjiru,
      {
        type: 'member-added',
        member: card(person('kamau')),
        role: 'viewer',
        details: false,
        treeKey: tree.keys.current,
        detailsKey: tree.details.current,
      },
      await logHeadOf(history.at(-1)!),
    )
    expect(await read([...history, swapped])).toBe('mismatch')
    // The inviter must be in the log at that head, with these keys and the right to invite.
    const named = (accountId: string, signPublicKey: Uint8Array): LogAnchor => ({
      type: 'invite',
      head: payload.logHead,
      inviter: { accountId, signPublicKey },
    })
    const { signPublicKey } = wanjiru.identity
    expect(await read(tree.entries, undefined, named('wanjiru', signPublicKey))).toBe('accepted')
    expect(await read(tree.entries, undefined, named('stranger', signPublicKey))).toBe('fork')
    const other = generateIdentity().signPublicKey
    expect(await read(tree.entries, undefined, named('wanjiru', other))).toBe('fork')
    const juma = tree.entries.length
    const viewer = (await tree.view()).member('juma')!.identity.signPublicKey
    expect(juma).toBeGreaterThan(0)
    expect(await read(tree.entries, undefined, named('juma', viewer))).toBe('fork')
  })

  // The entry that adds the newcomer must come after the head, or an old log would do.
  test('being added before the head that was sent is not an invitation', async () => {
    const { tree, wanjiru, juma } = await family()
    const anchor: LogAnchor = {
      type: 'invite',
      head: tree.head!,
      inviter: { accountId: wanjiru.accountId, signPublicKey: wanjiru.identity.signPublicKey },
    }
    expect(await code(() => tree.view(tree.entries, anchor, reading(juma)))).toBe('fork')
  })

  // Commitments are public in the log, so a server can copy them into a log of its own. The head
  // travels inside the link's encrypted payload instead.
  test('a view link anchors on the log head it carries', async () => {
    const { tree, wanjiru } = await family()
    const invite = await createInvite({
      inviteId: 'invite-view',
      mode: 'view',
      role: 'viewer',
      inviter: wanjiru.identity,
      inviterAccountId: wanjiru.accountId,
      treeId: TREE,
      inviterName: 'Wanjiru',
      treeTitleHint: 'Kamau',
      treeKey: tree.keys.current,
      logHead: tree.head!,
    })
    const payload = openInvitePayload(
      await unlockInvite(parseInviteFragment(invite.fragment)),
      invite.sealedPayload,
    )
    const anchor: LogAnchor = { type: 'known', head: payload.logHead }
    // A view-link reader has no account.
    expect(await code(() => tree.view(tree.entries, anchor, null))).toBe('accepted')
    const forged = await Tree.create(person('wanjiru'))
    await forged.add(person('njeri'), 'editor')
    await forged.add(person('juma'), 'viewer')
    expect(await code(() => forged.view(forged.entries, anchor, null))).toBe('fork')
  })

  test('the server can check the chain and signatures without libsodium', async () => {
    const { tree } = await family()
    let prev = new Uint8Array(32)
    for (const [index, entry] of tree.entries.entries()) {
      const parsed = parseLogEntry(entry)
      expect(parsed).toMatchObject({ treeId: TREE, seq: index })
      expect(parsed.prevHash).toEqual(prev)
      prev = new Uint8Array(await logEntryHash(entry))
      const key = await crypto.subtle.importKey(
        'raw',
        tree.owner.device.publicKey.slice(),
        'Ed25519',
        false,
        ['verify'],
      )
      expect(
        await crypto.subtle.verify(
          'Ed25519',
          key,
          parsed.signature.slice(),
          parsed.signingMessage.slice(),
        ),
      ).toBe(true)
    }
  })

  test('parsing rejects truncated, extended and unknown entries', async () => {
    const { tree } = await family()
    const entry = tree.entries[1]!
    for (let length = 0; length < entry.length; length += 7) {
      expect(errorCode(() => parseLogEntry(entry.slice(0, length)))).not.toBe('accepted')
    }
    expect(errorCode(() => parseLogEntry(Uint8Array.from([...entry, 0])))).toBe('malformed')
    const body = encodeLogBody({
      ...parseLogEntry(entry),
      event: { type: 'member-removed', accountId: 'a' },
    })
    const signature = signAsDevice(tree.owner.device, 'membership', body)
    // Stream kind and type bytes that do not exist.
    for (const offset of [2, 2 + 1 + 2 + TREE.length + 8 + 32]) {
      const changed = body.slice()
      changed[offset] = 99
      expect(errorCode(() => parseLogEntry(Uint8Array.from([...changed, ...signature])))).not.toBe(
        'accepted',
      )
    }
  })
})

// ---------------------------------------------------------------------------------------------

describe('which envelopes a client applies', () => {
  test('by the role and details access the log records', async () => {
    const { tree, wanjiru, njeri, juma } = await family()
    const client = await reader(tree)
    const accepted = client.open(envelope(tree, njeri), njeri)
    expect(accepted).toMatchObject({ status: 'accepted', accountId: 'njeri', role: 'editor' })
    const verdict = (author: Person, kind: EnvelopeKind) =>
      client.verdict(envelope(tree, author, { kind }), author)
    expect(verdict(wanjiru, 'update')).toBe('accepted')
    expect(verdict(njeri, 'details-update')).toBe('accepted')
    expect(verdict(juma, 'inbox')).toBe('accepted')
    expect(verdict(juma, 'update')).toBe('unauthorised')
    expect(verdict(juma, 'snapshot')).toBe('unauthorised')
    expect(verdict(juma, 'details-inbox')).toBe('unauthorised')
    expect(verdict(person('stranger'), 'inbox')).toBe('unauthorised')
    // A server's certificate under a member's account id.
    expect(verdict(person('njeri', njeri.deviceId), 'update')).toBe('bad-signature')
    // Another member's certificate for this envelope.
    expect(client.verdict(envelope(tree, juma, { kind: 'inbox' }), njeri)).toBe('wrong-context')
  })

  test('only the kinds the channel expects, and never another tree or key', async () => {
    const { tree, juma } = await family()
    const client = await reader(tree)
    const inbox = envelope(tree, juma, { kind: 'inbox' })
    expect(
      errorCode(() =>
        openTreeEnvelope(inbox, {
          view: client.view,
          keys: tree.keys,
          certificates: [juma.certificate],
          kinds: ['update', 'snapshot'],
          replayGuard: client.replayGuard,
          clientIds: client.clientIds,
          startingClientIds: () => [],
        }),
      ),
    ).toBe('wrong-context')
    expect(errorCode(() => envelope(tree, juma, { key: tree.details.current }))).toBe(
      'invalid-argument',
    )
  })

  test('a removed member cannot write, even backdated with the old key', async () => {
    const { tree, wanjiru, njeri } = await family()
    const oldKeys = tree.keys.current
    const oldHead = tree.head!
    const first = envelope(tree, njeri)
    await tree.append(wanjiru, { type: 'member-removed', accountId: njeri.accountId })
    await tree.rotate([{ who: njeri, envelope: first }])
    const client = await reader(tree)
    // What she wrote before the rotation still counts.
    expect(client.verdict(first, njeri)).toBe('accepted')
    // With the old key and an old log head, a later write is refused.
    const backdated = envelope(tree, njeri, { follows: first, key: oldKeys, logHead: oldHead })
    expect(client.verdict(backdated, njeri)).toBe('unauthorised')
    // Under the new epoch she is nobody.
    expect(client.verdict(envelope(tree, njeri, { follows: first }), njeri)).toBe('unauthorised')
    // A device the rotation did not list has nothing in the old epoch.
    const spare = person('njeri', 'njeri-spare', njeri.identity)
    expect(client.verdict(envelope(tree, spare, { key: oldKeys, logHead: oldHead }), spare)).toBe(
      'unauthorised',
    )
  })

  test('a demotion and a revoked device take effect at the new epoch', async () => {
    const { tree, wanjiru, njeri } = await family()
    await tree.append(wanjiru, {
      type: 'role-changed',
      accountId: njeri.accountId,
      role: 'viewer',
      details: false,
    })
    await tree.rotate()
    let client = await reader(tree)
    expect(client.verdict(envelope(tree, njeri), njeri)).toBe('unauthorised')
    expect(client.verdict(envelope(tree, njeri, { kind: 'inbox' }), njeri)).toBe('accepted')

    await tree.append(wanjiru, {
      type: 'device-revoked',
      accountId: njeri.accountId,
      deviceId: njeri.deviceId,
      devicePublicKey: njeri.device.publicKey,
    })
    await tree.rotate()
    client = await reader(tree)
    expect(client.verdict(envelope(tree, njeri, { kind: 'inbox' }), njeri)).toBe('unauthorised')
    const replacement = person('njeri', 'njeri-new', njeri.identity)
    expect(client.verdict(envelope(tree, replacement, { kind: 'inbox' }), replacement)).toBe(
      'accepted',
    )
  })

  test('someone added later has no say in earlier epochs', async () => {
    const { tree, wanjiru, juma } = await family()
    const oldKeys = tree.keys.current
    const oldHead = tree.head!
    await tree.append(wanjiru, { type: 'member-removed', accountId: juma.accountId })
    await tree.rotate()
    const kamau = person('kamau')
    await tree.add(kamau, 'editor')
    const client = await reader(tree)
    const early = envelope(tree, kamau, { key: oldKeys, logHead: oldHead })
    expect(client.verdict(early, kamau)).toBe('unauthorised')
    expect(client.verdict(envelope(tree, kamau), kamau)).toBe('accepted')
  })

  test('holds what it cannot judge yet', async () => {
    const { tree, njeri } = await family()
    const client = await reader(tree)
    const ahead = envelope(tree, njeri, { key: generateTreeKey(TREE, 2) })
    expect(client.verdict(ahead, njeri)).toBe('epoch-ahead')
    const unseen = { seq: client.view.head.seq + 1, hash: new Uint8Array(32) }
    expect(client.verdict(envelope(tree, njeri, { logHead: unseen }), njeri)).toBe('log-behind')
    // Withheld or reordered: nothing is lost, the later one waits.
    const first = envelope(tree, njeri)
    const second = envelope(tree, njeri, { follows: first })
    expect(client.verdict(second, njeri)).toBe('gap')
    expect(client.verdict(first, njeri)).toBe('accepted')
    expect(client.verdict(second, njeri)).toBe('accepted')
    expect(client.verdict(second, njeri)).toBe('replay')
  })

  test('notices an author who saw another log, and names them', async () => {
    const { tree, njeri } = await family()
    const client = await reader(tree)
    const forked = { seq: 1, hash: new Uint8Array(32).fill(9) }
    const claim = envelope(tree, njeri, { logHead: forked })
    expect(client.verdict(claim, njeri)).toBe('fork')
    expect(() => client.open(claim, njeri)).toThrow(expect.objectContaining({ accountId: 'njeri' }))
    // A message under a key of that epoch which this log never had.
    const other = envelope(tree, njeri, { key: generateTreeKey(TREE) })
    expect(() => client.open(other, njeri)).toThrow(
      expect.objectContaining({ code: 'decrypt-failed', accountId: 'njeri' }),
    )
    expect(client.replayGuard.toJSON().streams).toEqual({})
  })

  test('a Yjs client id belongs to the first device that wrote with it', async () => {
    const { tree, wanjiru, njeri } = await family()
    const client = await reader(tree)
    expect(client.verdict(envelope(tree, njeri, { clientIds: [7] }), njeri)).toBe('accepted')
    // Wanjiru's device writes words under Njeri's client id.
    const forged = envelope(tree, wanjiru, { clientIds: [8, 7] })
    expect(client.verdict(forged, wanjiru)).toBe('unauthorised')
    expect(client.clientIds.owner('main', 8)).toBeUndefined()
    // The refused envelope used its counter, so the device is not stuck.
    const next = envelope(tree, wanjiru, { follows: forged, clientIds: [8] })
    expect(client.verdict(next, wanjiru)).toBe('accepted')
    // The details document is a separate one.
    const other = envelope(tree, wanjiru, { kind: 'details-update', clientIds: [7] })
    expect(client.verdict(other, wanjiru)).toBe('accepted')
    // A snapshot holds everyone's structs and claims nothing.
    const snapshot = envelope(tree, wanjiru, { kind: 'snapshot', clientIds: [7, 99] })
    expect(client.verdict(snapshot, wanjiru)).toBe('accepted')
    expect(client.clientIds.owner('main', 99)).toBeUndefined()
    const restored = new ClientIdRegistry(client.clientIds.toJSON())
    expect(restored.owner('main', 7)).toBe(client.clientIds.owner('main', 7))
  })

  test('a member without the details key cannot open details envelopes', async () => {
    const { tree, njeri } = await family()
    const view = await tree.view()
    expect(
      errorCode(() =>
        openTreeEnvelope(envelope(tree, njeri, { kind: 'details-update' }), {
          view,
          keys: tree.keys,
          certificates: [njeri.certificate],
          kinds: ['details-update'],
          replayGuard: new ReplayGuard(),
          clientIds: new ClientIdRegistry(),
          startingClientIds: () => [],
        }),
      ),
    ).toBe('unknown-epoch')
  })

  test('vault records need a device certified by the account itself', () => {
    const me = person('wanjiru')
    const key = deriveVaultKey(generateUserMasterKey(), me.accountId)
    const record = (author: Person) =>
      sealEnvelope(key, author.device, {
        kind: 'vault',
        deviceId: author.deviceId,
        after: CHAIN_START,
        authorAccountId: author.accountId,
        createdAt: AT,
        logHead: { seq: 0, hash: new Uint8Array(32) },
        clientIds: [],
        stateVector: new Uint8Array(),
        body: bytes('note'),
      })
    const open = (author: Person) =>
      errorCode(() =>
        openVaultEnvelope(record(author), {
          key,
          certificate: author.certificate,
          identitySignPublicKey: me.identity.signPublicKey,
          replayGuard: new ReplayGuard(),
        }),
      )
    expect(open(me)).toBe('accepted')
    expect(open(person('wanjiru'))).toBe('bad-signature')
  })
})

describe('what the sync server checks on a push', () => {
  const header = {
    kind: 'update' as EnvelopeKind,
    streamId: TREE,
    deviceId: 'd1',
    epoch: 4,
    counter: 8,
    prevHash: new Uint8Array(32).fill(7),
  }
  const expected = {
    treeId: TREE,
    sessionDeviceId: 'd1',
    deviceRevoked: false,
    role: 'editor' as const,
    details: false,
    currentEpoch: 4,
    last: { counter: 7, hash: new Uint8Array(32).fill(7) },
    rotating: false,
    held: false,
    certified: true,
  }

  test.each([
    [{}, {}, undefined],
    [{ streamId: 'tree-2' }, {}, 'wrong-stream'],
    [{ deviceId: 'd2' }, {}, 'wrong-device'],
    [{}, { deviceRevoked: true }, 'revoked'],
    [{}, { role: 'viewer' as const }, 'role'],
    [{ kind: 'details-update' as const }, {}, 'role'],
    [{ kind: 'vault' as const }, {}, 'role'],
    [{ epoch: 3 }, {}, 'epoch-stale'],
    [{ epoch: 5 }, {}, 'epoch-stale'],
    [{ counter: 7 }, {}, 'counter'],
    [{ counter: 9 }, {}, 'counter'],
    [{ prevHash: new Uint8Array(32).fill(8) }, {}, 'chain'],
    [{}, { rotating: true }, 'rotating'],
    [{}, { certified: false }, 'uncertified'],
  ])('%j %j', (head, state, rejection) => {
    expect(checkEnvelopePush({ ...header, ...head }, { ...expected, ...state })).toBe(rejection)
  })

  test('who may write what', () => {
    expect(mayWrite('viewer', false, 'inbox')).toBe(true)
    expect(mayWrite('viewer', true, 'details-inbox')).toBe(true)
    expect(mayWrite('viewer', true, 'details-update')).toBe(false)
    expect(mayWrite('owner', true, 'details-snapshot')).toBe(true)
    expect(mayWrite('editor', false, 'details-inbox')).toBe(false)
  })
})

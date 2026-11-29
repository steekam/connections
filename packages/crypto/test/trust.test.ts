// Crypto review 2: replacing identity keys end to end (F4, F5), tying a verified identity to where
// it was verified (F6), invites made by editors (F8) and numbered share sets (F10).
import { beforeAll, describe, expect, test } from 'vitest'
import { confirmClosedEnvelopes } from '../src/acceptance'
import { ReplayGuard } from '../src/envelope'
import { generateIdentity, issueDeviceCertificate, safetyCode } from '../src/identity'
import {
  createInvite,
  inviteBindingMac,
  openInvitePayload,
  parseInviteFragment,
  unlockInvite,
} from '../src/invite'
import {
  admitInvitee,
  createInviteAttestation,
  readInviteAttestation,
} from '../src/invite-attestation'
import {
  type LogAnchor,
  identityForTree,
  logHeadOf,
  replayMembershipLog,
  retireMovedIdentities,
} from '../src/membership'
import { generateRecoveryKit, recoveryKitKeys } from '../src/recovery-kit'
import { rotateMasterKey } from '../src/rotate'
import { recoveryCancelled } from '../src/server-rules'
import { init } from '../src/sodium'
import { acceptRecoveryShare, createSocialRecovery } from '../src/social-recovery'
import { generateTreeKey, unwrapTreeKey, wrapTreeKey } from '../src/tree-keys'
import { planRotation } from '../src/tree-rotation'
import { type VerifiedIdentity, confirmSafetyCode } from '../src/verified-identity'
import { asyncErrorCode, errorCode, verified } from './helpers'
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

// The same device, certified again under another identity.
function recertified(who: Person, identity = generateIdentity()): Person {
  const certificate = issueDeviceCertificate(identity, {
    accountId: who.accountId,
    deviceId: who.deviceId,
    devicePublicKey: who.device.publicKey,
    createdAt: AT + 1,
  })
  return { ...who, identity, certificate }
}

const signerOf = (who: Person) => ({ deviceKey: who.device, certificate: who.certificate })

describe('replacing identity keys (F4)', () => {
  test('old envelopes stay readable, and the stream goes on under the new identity', async () => {
    const { tree, njeri } = await family()
    const first = envelope(tree, njeri)
    const moved = recertified(njeri)
    const both = [moved.certificate, njeri.certificate]
    // Until the tree records the new identity, only the old certificate counts there.
    const before = await reader(tree)
    const early = envelope(tree, moved, { follows: first })
    expect(before.verdict(first, njeri)).toBe('accepted')
    expect(before.verdict(early, moved)).toBe('bad-signature')
    expect(before.verdict(early, njeri)).toBe('accepted')

    await tree.append(tree.owner, { type: 'identity-changed', identity: card(moved) })
    await tree.rotate([{ who: njeri, envelope: early }])
    const client = await reader(tree)
    const view = client.view
    // A reader that holds only the newest certificate loses the old envelopes.
    client.confirmed = confirmClosedEnvelopes(view, [first, early])
    expect(errorCode(() => client.open(first, moved))).toBe('bad-signature')
    const withHistory = (data: Uint8Array) => client.open(data, njeri, both).status
    expect(withHistory(first)).toBe('accepted')
    expect(withHistory(early)).toBe('accepted')
    expect(withHistory(envelope(tree, moved, { follows: early }))).toBe('accepted')
    expect(identityForTree(view, 'njeri', [moved.identity, njeri.identity])).toBe(moved.identity)
  })

  test('a sole owner records their own new identity and carries on', async () => {
    const wanjiru = person('wanjiru')
    const tree = await Tree.create(wanjiru)
    const moved = recertified(wanjiru)
    const view = await tree.view()
    const planned = await planRotation({
      view,
      keys: tree.keys,
      detailsKeys: tree.details,
      changes: [
        { type: 'own-identity-changed', identity: moved.identity, certificate: moved.certificate },
      ],
      replayGuard: new ReplayGuard(),
      signer: signerOf(wanjiru),
      at: AT,
    })
    const entries = [...tree.entries, ...planned.logEntries]
    const me = reading(moved, wanjiru.identity)
    const after = await tree.view(entries, { type: 'created-by-me' }, me)
    expect(after.member('wanjiru')!.identity.sameKeys(moved.identity)).toBe(true)
    // The new keys are wrapped to the new identity: the old secrets open nothing from now on (F5).
    const wrap = planned.wraps.find((w) => w.scope === 'main')!
    const expected = { treeId: TREE, epoch: 2, commitment: after.commitment(2, 'main')! }
    expect(unwrapTreeKey(moved.identity, wrap.wrappedKey, expected).epoch).toBe(2)
    expect(errorCode(() => unwrapTreeKey(wanjiru.identity, wrap.wrappedKey, expected))).toBe(
      'decrypt-failed',
    )
    // And the certificate under the old identity signs nothing more.
    const note = tree.entry(
      wanjiru,
      { type: 'identity-changed', accountId: 'wanjiru', own: generateIdentity() },
      await logHeadOf(entries.at(-1)!),
    )
    expect(await code(() => tree.view([...entries, note], undefined, me))).toBe('bad-signature')
  })

  test('old secrets are dropped only once no tree records them', async () => {
    const { tree, wanjiru, njeri } = await family()
    const other = await Tree.create(njeri)
    const identity = generateIdentity()
    await tree.append(wanjiru, {
      type: 'identity-changed',
      identity: verified(identity, 'njeri'),
    })
    await tree.rotate()
    const moved = await tree.view(tree.entries, undefined, reading(wanjiru))
    const unmoved = await other.view()
    const retire = (views: Awaited<ReturnType<Tree['view']>>[]) =>
      retireMovedIdentities({ accountId: 'njeri', previous: [njeri.identity], retired: [], views })
    expect(retire([moved, unmoved]).previous).toEqual([njeri.identity])
    const dropped = retire([moved])
    expect(dropped.previous).toEqual([])
    expect(dropped.retired).toEqual([
      {
        signPublicKey: njeri.identity.signPublicKey,
        boxPublicKey: njeri.identity.boxPublicKey,
      },
    ])
    // The public keys still let the account read its own history.
    const history = { accountId: 'njeri', identities: [identity, ...dropped.retired] }
    expect(
      await code(() => tree.view(tree.entries, { type: 'known', head: moved.head }, history)),
    ).toBe('accepted')
  })

  test('someone who copied the old account data gets no later tree key (F5)', async () => {
    const { tree, wanjiru, juma } = await family()
    const kit = recoveryKitKeys(generateRecoveryKit())
    const rotation = rotateMasterKey({
      accountId: 'juma',
      current: { identity: juma.identity, previous: [], retired: [], version: 1 },
      unlockKeys: [kit.unlockKey],
      reason: 'trustee-removed',
    })
    await tree.append(wanjiru, {
      type: 'identity-changed',
      identity: verified(rotation.identity, 'juma'),
    })
    await tree.rotate()
    const view = await tree.view()
    const wrapped = wrapTreeKey(tree.keys.current, view.member('juma')!.identity)
    const expected = { treeId: TREE, epoch: 2, commitment: view.commitment(2, 'main')! }
    expect(errorCode(() => unwrapTreeKey(juma.identity, wrapped, expected))).toBe('decrypt-failed')
  })
})

describe('an identity counts only where it was verified (F6)', () => {
  // Mallory adds an "njeri" with Mallory's keys to Mallory's own tree.
  async function mallorysTree() {
    const mallory = person('mallory')
    const tree = await Tree.create(mallory)
    const fake = person('njeri')
    await tree.add(fake, 'viewer')
    const view = await replayMembershipLog(tree.entries, {
      treeId: TREE,
      anchor: { type: 'known', head: tree.head! },
      me: null,
    })
    return { fake, fromLog: view.member('njeri')!.identity }
  }

  test('keys from one tree cannot be given the keys of another', async () => {
    const { fromLog } = await mallorysTree()
    expect(fromLog.treeId).toBe(TREE)
    expect(errorCode(() => wrapTreeKey(generateTreeKey(TREE), fromLog))).toBe('accepted')
    expect(errorCode(() => wrapTreeKey(generateTreeKey('tree-2'), fromLog))).toBe('wrong-context')
    // Nor added to another tree's log, which would make them that tree's own.
    const wanjiru = person('wanjiru')
    const mine = await Tree.create(wanjiru)
    const add = (member: VerifiedIdentity, treeId: string) =>
      errorCode(() =>
        mine.entry(
          wanjiru,
          {
            type: 'member-added',
            member,
            role: 'viewer',
            details: false,
            treeKey: generateTreeKey(treeId),
            detailsKey: mine.details.current,
          },
          mine.head,
          treeId,
        ),
      )
    expect(add(fromLog, 'tree-2')).toBe('wrong-context')
    expect(
      errorCode(() =>
        mine.entry(wanjiru, { type: 'identity-changed', identity: fromLog }, mine.head, 'tree-2'),
      ),
    ).toBe('wrong-context')
    // The signer's own keys are the one thing taken without that check, and only for the signer.
    expect(
      errorCode(() =>
        mine.entry(wanjiru, {
          type: 'identity-changed',
          accountId: 'njeri',
          own: generateIdentity(),
        }),
      ),
    ).toBe('invalid-argument')
    // A scanned code carries no tree.
    expect(card(person('kamau')).treeId).toBeUndefined()
  })

  test('trustees come only from a QR scan or a compared safety code', async () => {
    const owner = generateIdentity()
    const { fromLog, fake } = await mallorysTree()
    const trustees = [verified(generateIdentity(), 'a'), verified(generateIdentity(), 'b')]
    const setUp = (third: VerifiedIdentity) =>
      createSocialRecovery({
        accountId: 'wanjiru',
        owner,
        generation: 1,
        threshold: 3,
        delaySeconds: 0,
        trustees: [...trustees, third],
      })
    expect(await asyncErrorCode(() => setUp(fromLog))).toBe('unconfirmed-identity')
    // The code the real Njeri reads out is not the one for Mallory's keys.
    const real = generateIdentity()
    const heard = safetyCode(real.signPublicKey, real.boxPublicKey)
    expect(errorCode(() => confirmSafetyCode(fromLog, heard))).toBe('mismatch')
    const right = safetyCode(fake.identity.signPublicKey, fake.identity.boxPublicKey)
    const confirmed = confirmSafetyCode(fromLog, right.replaceAll(' ', '-'))
    expect(confirmed.source).toBe('safety-code')
    expect(confirmed.treeId).toBeUndefined()
    expect(await asyncErrorCode(() => setUp(confirmed))).toBe('accepted')

    // The trustee's side takes no owner on a tree's word either.
    const ownerCard = verified(owner, 'wanjiru')
    const trustee = generateIdentity()
    const social = await setUp(verified(trustee, 'c'))
    const share = social.shares[2]!.sealedShare
    const wanjiru = person('wanjiru', 'phone', owner)
    const tree = await Tree.create(wanjiru)
    const logged = (await tree.view()).member('wanjiru')!.identity
    const accept = (as: VerifiedIdentity) => () =>
      acceptRecoveryShare(trustee, share, as, undefined)
    expect(errorCode(accept(logged))).toBe('unconfirmed-identity')
    expect(errorCode(accept(ownerCard))).toBe('accepted')
  })

  test('a log that gives the reader other keys fails loudly until it is put right', async () => {
    const { tree, wanjiru, njeri } = await family()
    await tree.append(wanjiru, {
      type: 'role-changed',
      accountId: 'njeri',
      role: 'owner',
      details: true,
    })
    const mallory = person('mallory')
    await tree.add(mallory, 'owner')
    const before = (await tree.view()).head
    // A co-owner gives Njeri keys of their own choosing.
    const planted = generateIdentity()
    await tree.append(mallory, { type: 'identity-changed', identity: verified(planted, 'njeri') })
    await tree.rotate()
    const asNjeri = () => tree.view(tree.entries, { type: 'known', head: before }, reading(njeri))
    expect(await code(asNjeri)).toBe('mismatch')
    await tree.append(mallory, { type: 'identity-changed', identity: card(njeri) })
    await tree.rotate()
    expect(await code(asNjeri)).toBe('accepted')
    // Njeri is told too, and by whom.
    const fake = safetyCode(planted.signPublicKey, planted.boxPublicKey)
    expect((await asNjeri()).foreignKeyRecords()).toMatchObject([
      { byAccountId: 'mallory', safetyCode: fake },
    ])
    // Everyone else is told, with both safety codes.
    const view = await tree.view()
    const old = safetyCode(njeri.identity.signPublicKey, njeri.identity.boxPublicKey)
    expect(view.identityChanges()).toMatchObject([
      { accountId: 'njeri', byAccountId: 'mallory', previousSafetyCode: old, safetyCode: fake },
      { accountId: 'njeri', byAccountId: 'mallory', previousSafetyCode: fake, safetyCode: old },
    ])
    expect(view.identityChanges(before)).toHaveLength(2)
    expect(view.identityChanges(view.head)).toEqual([])
  })

  test('someone removed and added again with other keys is noticed', async () => {
    const { tree, wanjiru, juma } = await family()
    await tree.append(wanjiru, { type: 'member-removed', accountId: juma.accountId })
    await tree.rotate()
    await tree.add(person('juma'), 'viewer')
    expect((await tree.view()).identityChanges()).toMatchObject([{ accountId: 'juma' }])
  })
})

describe('an editor invites and an owner admits (F8)', () => {
  async function invited(role: 'viewer' | 'editor' = 'editor', editorDetails = true) {
    const wanjiru = person('wanjiru')
    const njeri = person('njeri')
    const juma = person('juma')
    const tree = await Tree.create(wanjiru)
    await tree.add(njeri, 'editor', editorDetails)
    await tree.add(juma, 'viewer')
    const invite = await createInvite({
      inviteId: 'invite-1',
      mode: 'join',
      role,
      inviter: njeri.identity,
      inviterAccountId: njeri.accountId,
      treeId: TREE,
      inviterName: 'Njeri',
      treeTitleHint: 'Kamau',
      logHead: tree.head!,
    })
    const keys = await unlockInvite(parseInviteFragment(invite.fragment))
    const payload = openInvitePayload(keys, invite.sealedPayload)
    const kamau = person('kamau')
    const redemption = {
      accountId: kamau.accountId,
      signPublicKey: kamau.identity.signPublicKey,
      boxPublicKey: kamau.identity.boxPublicKey,
    }
    const bindingMac = inviteBindingMac(keys, redemption)
    const attestation = createInviteAttestation(invite.keys, {
      treeId: TREE,
      invitee: redemption,
      bindingMac,
      role,
    })
    // The editor posts it to the inbox; the owner opens it like any envelope.
    const post = async (author = njeri, body = attestation, kind: 'inbox' | 'update' = 'inbox') => {
      const client = await reader(tree)
      const verdict = client.open(envelope(tree, author, { kind, body }), author)
      if (verdict.status !== 'accepted') throw new Error(verdict.reason)
      return { verdict, view: client.view }
    }
    const heard = safetyCode(kamau.identity.signPublicKey, kamau.identity.boxPublicKey)
    const anchor: LogAnchor = {
      type: 'invite',
      head: payload.logHead,
      inviter: { accountId: payload.inviterAccountId, signPublicKey: payload.inviterSignPublicKey },
    }
    const sent = { redemption, bindingMac, attestation, invite, keys, anchor }
    return { tree, wanjiru, njeri, juma, kamau, post, heard, ...sent }
  }

  test('from invite to a newcomer who believes the log', async () => {
    const { tree, wanjiru, kamau, post, heard, anchor } = await invited()
    const { verdict, view } = await post()
    expect(readInviteAttestation(verdict, view)).toEqual({
      inviteId: 'invite-1',
      accountId: 'kamau',
      attestedBy: 'njeri',
      maxRole: 'editor',
      maxDetails: true,
    })
    const admitted = admitInvitee(verdict, view, {
      heardSafetyCode: heard,
      role: 'editor',
      details: true,
    })
    await tree.append(wanjiru, {
      type: 'member-added',
      ...admitted,
      treeKey: tree.keys.current,
      detailsKey: tree.details.current,
    })
    const joined = await tree.view(tree.entries, anchor, reading(kamau))
    expect(joined.member('kamau')).toMatchObject({ role: 'editor', details: true })
  })

  test('no more than the invite offers and the editor holds', async () => {
    const asViewer = await invited('viewer', false)
    const { verdict, view } = await asViewer.post()
    expect(readInviteAttestation(verdict, view)).toMatchObject({
      maxRole: 'viewer',
      maxDetails: false,
    })
    const admit = (role: 'viewer' | 'editor' | 'owner', details: boolean) =>
      errorCode(() =>
        admitInvitee(verdict, view, { heardSafetyCode: asViewer.heard, role, details }),
      )
    expect(admit('viewer', false)).toBe('accepted')
    expect(admit('editor', false)).toBe('unauthorised')
    expect(admit('viewer', true)).toBe('unauthorised')
    // An attestation that claims more than the editor has is cut down to the editor's role.
    const raised = await invited()
    const greedy = raised.attestation.slice()
    greedy[greedy.length - 1] = 3
    const opened = await raised.post(raised.njeri, greedy)
    expect(readInviteAttestation(opened.verdict, opened.view).maxRole).toBe('editor')
  })

  test('the owner checks the safety code, the author and the keys', async () => {
    const context = await invited()
    const { post, njeri, juma, redemption, bindingMac, invite, attestation, tree, wanjiru } =
      context
    const { verdict, view } = await post()
    const other = generateIdentity()
    expect(
      errorCode(() =>
        admitInvitee(verdict, view, {
          heardSafetyCode: safetyCode(other.signPublicKey, other.boxPublicKey),
          role: 'viewer',
          details: false,
        }),
      ),
    ).toBe('mismatch')
    const read = async (...args: Parameters<typeof post>) => {
      const opened = await post(...args)
      return errorCode(() => readInviteAttestation(opened.verdict, opened.view))
    }
    expect(await read(juma)).toBe('unauthorised')
    expect(await read(njeri, attestation, 'update')).toBe('wrong-context')
    // The editor refuses keys the link secret did not vouch for.
    const swapped = { ...redemption, boxPublicKey: other.boxPublicKey }
    expect(
      errorCode(() =>
        createInviteAttestation(invite.keys, {
          treeId: TREE,
          invitee: swapped,
          bindingMac,
          role: 'editor',
        }),
      ),
    ).toBe('bad-signature')
    const elsewhere = createInviteAttestation(invite.keys, {
      treeId: 'tree-2',
      invitee: redemption,
      bindingMac,
      role: 'editor',
    })
    expect(await read(njeri, elsewhere)).toBe('wrong-context')
    // An editor who has since been demoted vouches for nobody.
    await tree.append(wanjiru, {
      type: 'role-changed',
      accountId: 'njeri',
      role: 'viewer',
      details: true,
    })
    await tree.rotate()
    const later = await tree.view()
    expect(errorCode(() => readInviteAttestation(verdict, later))).toBe('unauthorised')
  })

  test('disposing invite keys wipes the proof too', async () => {
    const { keys } = await invited()
    keys.dispose()
    expect(keys.proof).toEqual(new Uint8Array(32))
  })
})

describe('numbered share sets (F10)', () => {
  test('a trustee never takes an older set over a newer one', async () => {
    const owner = generateIdentity()
    const ownerCard = verified(owner, 'wanjiru')
    const trustees = [generateIdentity(), generateIdentity(), generateIdentity()]
    const set = async (generation: number) => {
      const social = await createSocialRecovery({
        accountId: 'wanjiru',
        owner,
        generation,
        threshold: 3,
        delaySeconds: 0,
        trustees: trustees.map((t, i) => verified(t, `t${i}`)),
      })
      return social.shares[0]!.sealedShare
    }
    const [first, second, rival] = [await set(1), await set(2), await set(2)]
    const accept = (share: Uint8Array, held?: ReturnType<typeof acceptRecoveryShare>) =>
      acceptRecoveryShare(trustees[0]!, share, ownerCard, held)
    const held = accept(second, accept(first))
    expect(held.generation).toBe(2)
    expect(errorCode(() => accept(first, held))).toBe('stale')
    expect(errorCode(() => accept(rival, held))).toBe('stale')
    expect(errorCode(() => accept(second, held))).toBe('accepted')
    expect(await asyncErrorCode(() => set(0))).toBe('invalid-argument')
  })

  test('one trustee alone cannot cancel a recovery, and any own device can', () => {
    const cancelled = (byAccountDevice: boolean, trusteeIds: string[]) =>
      recoveryCancelled({ byAccountDevice, trusteeIds })
    expect(cancelled(false, [])).toBe(false)
    expect(cancelled(false, ['a'])).toBe(false)
    expect(cancelled(false, ['a', 'a'])).toBe(false)
    expect(cancelled(false, ['a', 'b'])).toBe(true)
    expect(cancelled(true, [])).toBe(true)
  })
})

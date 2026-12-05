// Trusted-relative recovery as the release builds it (docs/architecture/trusted-recovery.md):
// 2 of 3 up to 3 of 5, an owner approval that replaces the wait, a trustee approval for the server,
// rotation of the set, the helper link, and the adversarial cases a reviewer would try first.
import fc from 'fast-check'
import { beforeAll, describe, expect, test } from 'vitest'
import { reveal } from '../src/handles'
import { createHelperInvite, openHelperNote } from '../src/helper-invite'
import { type Identity, generateIdentity, sealKeyBundle } from '../src/identity'
import {
  inviteBindingMac,
  parseInviteFragment,
  unlockInvite,
  verifyInviteBinding,
} from '../src/invite'
import { openSealed, seal, verifyDetached } from '../src/primitives'
import { recoveryApprovalMessage } from '../src/recovery-approval'
import { recoveryCancelled } from '../src/server-rules'
import { init } from '../src/sodium'
import {
  type HeldRecoveryShare,
  acceptRecoveryShare,
  approveRecoveryRequest,
  combineRecoveryShares,
  createRecoveryRequest,
  createSocialRecovery,
  observeRecoveryRequest,
  recoveryIdentityCheck,
  recoveryRequestFromSecret,
  recoveryRequestProof,
  recoveryRequestSecret,
  recoveryRequestWords,
  resealShareForRequest,
  signOwnerApproval,
  verifyOwnerApproval,
} from '../src/social-recovery'
import { generateUserMasterKey, wrapUserMasterKey } from '../src/umk'
import {
  confirmSafetyCode,
  exportConfirmedIdentity,
  identityCheckFromText,
  identityCheckFromWords,
  importConfirmedIdentity,
  identityQrText,
  verifyScannedIdentity,
} from '../src/verified-identity'
import { safetyCode } from '../src/identity'
import { asyncErrorCode, combinations, errorCode, flipBit, verified } from './helpers'

beforeAll(init)

const DELAY = 24 * 60 * 60
const FIRST_SEEN = 1_795_000_000_000
const AFTER_WAIT = FIRST_SEEN + DELAY * 1000
const SOON = FIRST_SEEN + 60_000

async function world(threshold = 2, count = 3, accountId = 'account-1') {
  const umk = generateUserMasterKey()
  const owner = generateIdentity()
  const ownerCard = verified(owner, accountId)
  const keyBundle = sealKeyBundle(umk, owner, accountId, 1)
  const people = Array.from({ length: count }, (_, i) => ({
    accountId: `trustee-${i}`,
    identity: generateIdentity(),
  }))
  const social = await createSocialRecovery({
    accountId,
    owner,
    generation: 1,
    threshold,
    delaySeconds: DELAY,
    trustees: people.map((p) => verified(p.identity, p.accountId)),
  })
  const wrappedUmk = wrapUserMasterKey(social.unlockKey, umk, accountId)
  const held = people.map((p, i) =>
    acceptRecoveryShare(p.identity, social.shares[i]!.sealedShare, ownerCard, undefined),
  )
  return { umk, owner, ownerCard, keyBundle, people, social, wrappedUmk, held, accountId }
}

type World = Awaited<ReturnType<typeof world>>

function ask(w: World, now = AFTER_WAIT, ownerApproval?: Uint8Array) {
  const request = createRecoveryRequest()
  const options = (i: number) => ({
    share: w.held[i]!,
    sealedShare: w.social.shares[i]!.sealedShare,
    requestPublicKey: request.publicKey,
    heardWords: recoveryRequestWords(request.publicKey),
    sighting: observeRecoveryRequest(request.publicKey, FIRST_SEEN),
    now,
    ...(ownerApproval ? { ownerApproval } : {}),
  })
  const answers = w.people.map((p, i) =>
    approveRecoveryRequest(p.identity, p.accountId, options(i)),
  )
  const checks = [
    identityCheckFromText(recoveryIdentityCheck(w.held[0]!).text),
    identityCheckFromWords(recoveryIdentityCheck(w.held[1]!).words),
  ]
  const recover = (
    shares: Uint8Array[],
    override: Partial<Parameters<typeof combineRecoveryShares>[1]> = {},
  ) =>
    combineRecoveryShares(request, {
      accountId: w.accountId,
      identityChecks: checks,
      resealedShares: shares,
      wrappedUmk: w.wrappedUmk,
      keyBundle: w.keyBundle,
      ...override,
    })
  return { request, options, answers, shares: answers.map((a) => a.resealedShare), recover, checks }
}

describe('thresholds', () => {
  test('2 of 3: every pair rebuilds the account, one never does', async () => {
    const w = await world(2, 3)
    const { shares, recover } = ask(w)
    for (const pair of combinations(shares, 2)) {
      const result = await recover(pair)
      expect(reveal(result.userMasterKey)).toEqual(reveal(w.umk))
    }
    for (const single of shares) {
      expect(await asyncErrorCode(() => recover([single]))).toBe('not-enough-shares')
    }
    expect(await asyncErrorCode(() => recover([]))).toBe('not-enough-shares')
  })

  test(
    'every allowed shape: threshold shares rebuild, one fewer never does',
    {
      timeout: 60_000,
    },
    async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.constantFrom([2, 3], [2, 4], [3, 4], [2, 5], [3, 5]),
          fc.integer({ min: 0, max: 1_000 }),
          async ([threshold, count], seed) => {
            const w = await world(threshold!, count!)
            const { shares, recover } = ask(w)
            const pick = (size: number) => {
              const all = combinations(shares, size)
              return all[seed % all.length]!
            }
            const result = await recover(pick(threshold!))
            expect(reveal(result.userMasterKey)).toEqual(reveal(w.umk))
            expect(await asyncErrorCode(() => recover(pick(threshold! - 1)))).toBe(
              'not-enough-shares',
            )
          },
        ),
        { numRuns: 8 },
      )
    },
  )

  test('two shares of a 3 of 5 set rebuild nothing', async () => {
    const w = await world(3, 5)
    const { shares, recover } = ask(w)
    for (const pair of combinations(shares, 2)) {
      expect(await asyncErrorCode(() => recover(pair))).toBe('not-enough-shares')
    }
  })
})

describe('wrong, foreign and tampered shares', () => {
  test('a share of another account does not help, and is named', async () => {
    const a = await world(2, 3, 'account-1')
    const b = await world(2, 3, 'account-2')
    const mine = ask(a)
    // The same request key, as if the server sealed another account's answers to it.
    const foreign = approveRecoveryRequest(b.people[0]!.identity, 'trustee-0', {
      ...ask(b).options(0),
      requestPublicKey: mine.request.publicKey,
      heardWords: recoveryRequestWords(mine.request.publicKey),
      sighting: observeRecoveryRequest(mine.request.publicKey, FIRST_SEEN),
    }).resealedShare
    // One real share and one from another account is one share short.
    expect(await asyncErrorCode(() => mine.recover([mine.shares[0]!, foreign]))).toBe(
      'not-enough-shares',
    )
    // With two real ones beside it, the foreign one is rejected and recovery still works.
    const result = await mine.recover([mine.shares[0]!, foreign, mine.shares[1]!])
    expect(result.rejected).toEqual([1])
  })

  test('a share from an older set of the same account does not mix with the new one', async () => {
    const w = await world(2, 3)
    const { request, shares, recover, options } = ask(w)
    const older = await createSocialRecovery({
      accountId: w.accountId,
      owner: w.owner,
      generation: 1,
      threshold: 2,
      delaySeconds: DELAY,
      trustees: w.people.map((p) => verified(p.identity, p.accountId)),
    })
    const oldHeld = acceptRecoveryShare(
      w.people[2]!.identity,
      older.shares[2]!.sealedShare,
      w.ownerCard,
      undefined,
    )
    const stale = resealShareForRequest(w.people[2]!.identity, {
      ...options(2),
      share: oldHeld,
      sealedShare: older.shares[2]!.sealedShare,
    })
    expect(request.publicKey).toBeTruthy()
    // One current share and one from the other set: neither set reaches two.
    expect(await asyncErrorCode(() => recover([shares[0]!, stale]))).toBe('not-enough-shares')
    const result = await recover([shares[0]!, stale, shares[1]!])
    expect(result.rejected).toEqual([1])
  })

  test('every bit of a sealed share, to the trustee and to the requester, is protected', async () => {
    const w = await world(2, 3)
    const { shares, recover } = ask(w)
    const sealed = w.social.shares[0]!.sealedShare
    const flips = [0, 7, 100, 8 * 40, sealed.length * 8 - 1]
    for (const bit of flips) {
      expect(
        errorCode(() =>
          acceptRecoveryShare(w.people[0]!.identity, flipBit(sealed, bit), w.ownerCard, undefined),
        ),
      ).not.toBe('accepted')
      const damaged = [flipBit(shares[0]!, bit % (shares[0]!.length * 8)), shares[1]!, shares[2]!]
      const result = await recover(damaged)
      expect(result.rejected).toContain(0)
    }
  })

  test('a share cannot be altered inside a box the server resealed', async () => {
    const w = await world(2, 3)
    const { request, shares, recover } = ask(w)
    const plain = openSealed(shares[0]!, request.publicKey, reveal(request))
    // The share bytes sit just before the 64-byte signature.
    const altered = seal(flipBit(plain, (plain.length - 64 - 9) * 8), request.publicKey)
    expect(await asyncErrorCode(() => recover([altered, shares[1]!]))).toBe('not-enough-shares')
  })
})

describe('approvals', () => {
  const requestFor = () => createRecoveryRequest()

  test('a trustee approval is for one request, one set and one trustee', async () => {
    const w = await world()
    const one = requestFor()
    const two = requestFor()
    const fields = (requestPublicKey: Uint8Array, signer = 'trustee-0') => ({
      accountId: w.accountId,
      signerAccountId: signer,
      setId: w.social.setId,
      requestPublicKey,
    })
    const { approval } = approveRecoveryRequest(w.people[0]!.identity, 'trustee-0', {
      share: w.held[0]!,
      sealedShare: w.social.shares[0]!.sealedShare,
      requestPublicKey: one.publicKey,
      heardWords: recoveryRequestWords(one.publicKey),
      sighting: observeRecoveryRequest(one.publicKey, FIRST_SEEN),
      now: AFTER_WAIT,
    })
    const signer = w.people[0]!.identity.signPublicKey
    const valid = (kind: 'trustee' | 'owner', f: ReturnType<typeof fields>) =>
      verifyDetached(approval, recoveryApprovalMessage(kind, f), signer)
    expect(valid('trustee', fields(one.publicKey))).toBe(true)
    // Replayed for another request: no.
    expect(valid('trustee', fields(two.publicKey))).toBe(false)
    // Claimed by another trustee: no.
    expect(valid('trustee', fields(one.publicKey, 'trustee-1'))).toBe(false)
    // For another set: no.
    const other = await world()
    expect(valid('trustee', { ...fields(one.publicKey), setId: other.social.setId })).toBe(false)
    // And a trustee's signature is not an owner's: the purposes differ.
    expect(errorCode(() => recoveryApprovalMessage('owner', fields(one.publicKey)))).toBe(
      'invalid-argument',
    )
  })

  test('the owner approval replaces the wait, for that request only', async () => {
    const w = await world()
    const request = requestFor()
    const other = requestFor()
    const base = {
      accountId: w.accountId,
      setId: w.social.setId,
    }
    const approval = signOwnerApproval(w.owner, { ...base, requestPublicKey: request.publicKey })
    expect(
      verifyOwnerApproval(approval, w.owner.signPublicKey, {
        ...base,
        requestPublicKey: request.publicKey,
      }),
    ).toBe(true)
    const reseal = (key: typeof request, ownerApproval?: Uint8Array) =>
      resealShareForRequest(w.people[0]!.identity, {
        share: w.held[0]!,
        sealedShare: w.social.shares[0]!.sealedShare,
        requestPublicKey: key.publicKey,
        heardWords: recoveryRequestWords(key.publicKey),
        sighting: observeRecoveryRequest(key.publicKey, FIRST_SEEN),
        now: SOON,
        ...(ownerApproval ? { ownerApproval } : {}),
      })
    // A minute in, with no approval: too early. With the owner's: it goes.
    expect(errorCode(() => reseal(request))).toBe('too-early')
    expect(errorCode(() => reseal(request, approval))).toBe('accepted')
    // Replayed on another request: the wait applies again.
    expect(errorCode(() => reseal(other, approval))).toBe('too-early')
    // Signed by someone who is not the owner: the wait applies.
    const stranger = signOwnerApproval(generateIdentity(), {
      ...base,
      requestPublicKey: request.publicKey,
    })
    expect(errorCode(() => reseal(request, stranger))).toBe('too-early')
    // A trustee's approval does not pass as the owner's.
    const trustee = approveRecoveryRequest(w.people[1]!.identity, 'trustee-1', {
      share: w.held[1]!,
      sealedShare: w.social.shares[1]!.sealedShare,
      requestPublicKey: request.publicKey,
      heardWords: recoveryRequestWords(request.publicKey),
      sighting: observeRecoveryRequest(request.publicKey, FIRST_SEEN),
      now: AFTER_WAIT,
    }).approval
    expect(errorCode(() => reseal(request, trustee))).toBe('too-early')
    // The typed words are still needed.
    expect(
      errorCode(() =>
        resealShareForRequest(w.people[0]!.identity, {
          share: w.held[0]!,
          sealedShare: w.social.shares[0]!.sealedShare,
          requestPublicKey: request.publicKey,
          heardWords: recoveryRequestWords(other.publicKey),
          sighting: observeRecoveryRequest(request.publicKey, FIRST_SEEN),
          now: SOON,
          ownerApproval: approval,
        }),
      ),
    ).toBe('mismatch')
  })

  test('the owner approval is for the set the share belongs to', async () => {
    const w = await world()
    const request = requestFor()
    const wrongSet = (await world()).social.setId
    const approval = signOwnerApproval(w.owner, {
      accountId: w.accountId,
      setId: wrongSet,
      requestPublicKey: request.publicKey,
    })
    expect(
      errorCode(() =>
        resealShareForRequest(w.people[0]!.identity, {
          share: w.held[0]!,
          sealedShare: w.social.shares[0]!.sealedShare,
          requestPublicKey: request.publicKey,
          heardWords: recoveryRequestWords(request.publicKey),
          sighting: observeRecoveryRequest(request.publicKey, FIRST_SEEN),
          now: SOON,
          ownerApproval: approval,
        }),
      ),
    ).toBe('too-early')
  })

  test('bits of an approval are all covered', async () => {
    const w = await world()
    const request = requestFor()
    const fields = {
      accountId: w.accountId,
      setId: w.social.setId,
      requestPublicKey: request.publicKey,
    }
    const approval = signOwnerApproval(w.owner, fields)
    for (let bit = 0; bit < approval.length * 8; bit += 7) {
      expect(verifyOwnerApproval(flipBit(approval, bit), w.owner.signPublicKey, fields)).toBe(false)
    }
  })
})

describe('cancelling', () => {
  test('an owner device stops a request alone, trustees need two', () => {
    expect(recoveryCancelled({ byAccountDevice: true, trusteeIds: [] })).toBe(true)
    expect(recoveryCancelled({ byAccountDevice: false, trusteeIds: ['t1'] })).toBe(false)
    // The same trustee twice is one trustee.
    expect(recoveryCancelled({ byAccountDevice: false, trusteeIds: ['t1', 't1'] })).toBe(false)
    expect(recoveryCancelled({ byAccountDevice: false, trusteeIds: ['t1', 't2'] })).toBe(true)
  })

  test('a request that was cancelled never gets answers that rebuild the account', async () => {
    // The gate is the server's; here the requester cannot rebuild from the shares of a request
    // it did not make, which is all a server that kept answering could offer.
    const w = await world()
    const real = ask(w)
    const other = ask(w)
    expect(await asyncErrorCode(() => real.recover(other.shares))).toBe('not-enough-shares')
  })
})

describe('rotation', () => {
  test('a new set makes the old shares and the old wrap useless together', async () => {
    const w = await world(2, 3)
    const next = await createSocialRecovery({
      accountId: w.accountId,
      owner: w.owner,
      generation: 2,
      threshold: 2,
      delaySeconds: DELAY,
      trustees: w.people.map((p) => verified(p.identity, p.accountId)),
    })
    const newWrap = wrapUserMasterKey(next.unlockKey, w.umk, w.accountId)
    const heldNew = w.people.map((p, i) =>
      acceptRecoveryShare(p.identity, next.shares[i]!.sealedShare, w.ownerCard, w.held[i]),
    )
    expect(heldNew.every((h) => h.generation === 2 && h.setId === next.setId)).toBe(true)
    const request = createRecoveryRequest()
    const answer = (i: number, share: HeldRecoveryShare, sealedShare: Uint8Array) =>
      resealShareForRequest(w.people[i]!.identity, {
        share,
        sealedShare,
        requestPublicKey: request.publicKey,
        heardWords: recoveryRequestWords(request.publicKey),
        sighting: observeRecoveryRequest(request.publicKey, FIRST_SEEN),
        now: AFTER_WAIT,
      })
    const checks = [
      identityCheckFromText(recoveryIdentityCheck(heldNew[0]!).text),
      identityCheckFromWords(recoveryIdentityCheck(heldNew[1]!).words),
    ]
    const recover = (shares: Uint8Array[], wrappedUmk: Uint8Array) =>
      combineRecoveryShares(request, {
        accountId: w.accountId,
        identityChecks: checks,
        resealedShares: shares,
        wrappedUmk,
        keyBundle: w.keyBundle,
      })
    const oldShares = [0, 1].map((i) => answer(i, w.held[i]!, w.social.shares[i]!.sealedShare))
    const newShares = [0, 1].map((i) => answer(i, heldNew[i]!, next.shares[i]!.sealedShare))
    // Old shares open only the old wrap; the new wrap needs the new ones.
    expect(reveal((await recover(oldShares, w.wrappedUmk)).userMasterKey)).toEqual(reveal(w.umk))
    expect(await asyncErrorCode(() => recover(oldShares, newWrap))).toBe('decrypt-failed')
    expect(reveal((await recover(newShares, newWrap)).userMasterKey)).toEqual(reveal(w.umk))
    expect(await asyncErrorCode(() => recover(newShares, w.wrappedUmk))).toBe('decrypt-failed')
  })

  test('a removed trustee holds a share that opens nothing in the new set', async () => {
    const w = await world(2, 4)
    const kept = w.people.slice(0, 3)
    const next = await createSocialRecovery({
      accountId: w.accountId,
      owner: w.owner,
      generation: 2,
      threshold: 2,
      delaySeconds: DELAY,
      trustees: kept.map((p) => verified(p.identity, p.accountId)),
    })
    const newWrap = wrapUserMasterKey(next.unlockKey, w.umk, w.accountId)
    const request = createRecoveryRequest()
    const seal2 = (i: number, share: HeldRecoveryShare, sealedShare: Uint8Array) =>
      resealShareForRequest(w.people[i]!.identity, {
        share,
        sealedShare,
        requestPublicKey: request.publicKey,
        heardWords: recoveryRequestWords(request.publicKey),
        sighting: observeRecoveryRequest(request.publicKey, FIRST_SEEN),
        now: AFTER_WAIT,
      })
    const removed = seal2(3, w.held[3]!, w.social.shares[3]!.sealedShare)
    const heldKept = [0].map((i) =>
      acceptRecoveryShare(
        w.people[i]!.identity,
        next.shares[i]!.sealedShare,
        w.ownerCard,
        w.held[i],
      ),
    )
    const keptShare = seal2(0, heldKept[0]!, next.shares[0]!.sealedShare)
    const checks = [
      identityCheckFromText(recoveryIdentityCheck(heldKept[0]!).text),
      identityCheckFromWords(recoveryIdentityCheck(heldKept[0]!).words),
    ]
    // The removed person plus one remaining person is two shares, but of different sets.
    expect(
      await asyncErrorCode(() =>
        combineRecoveryShares(request, {
          accountId: w.accountId,
          identityChecks: checks,
          resealedShares: [removed, keptShare],
          wrappedUmk: newWrap,
          keyBundle: w.keyBundle,
        }),
      ),
    ).toBe('not-enough-shares')
  })

  test('a trustee refuses an older set, or a different set of the same generation', async () => {
    const w = await world()
    const redo = (generation: number) =>
      createSocialRecovery({
        accountId: w.accountId,
        owner: w.owner,
        generation,
        threshold: 2,
        delaySeconds: DELAY,
        trustees: w.people.map((p) => verified(p.identity, p.accountId)),
      })
    const two = await redo(2)
    const heldTwo = acceptRecoveryShare(
      w.people[0]!.identity,
      two.shares[0]!.sealedShare,
      w.ownerCard,
      w.held[0],
    )
    expect(
      errorCode(() =>
        acceptRecoveryShare(
          w.people[0]!.identity,
          w.social.shares[0]!.sealedShare,
          w.ownerCard,
          heldTwo,
        ),
      ),
    ).toBe('stale')
    const rival = await redo(2)
    expect(
      errorCode(() =>
        acceptRecoveryShare(
          w.people[0]!.identity,
          rival.shares[0]!.sealedShare,
          w.ownerCard,
          heldTwo,
        ),
      ),
    ).toBe('stale')
    expect(
      errorCode(() =>
        acceptRecoveryShare(
          w.people[0]!.identity,
          two.shares[0]!.sealedShare,
          w.ownerCard,
          heldTwo,
        ),
      ),
    ).toBe('accepted')
  })

  test('a recovered account says which generation comes next', async () => {
    const w = await world()
    const { shares, recover } = ask(w)
    const result = await recover(shares)
    expect(result.generation).toBe(1)
    expect(result.setId).toBe(w.social.setId)
  })
})

describe('who the owner chose', () => {
  test('only confirmed identities can be kept, and they come back confirmed', async () => {
    const person = generateIdentity()
    const scanned = verified(person, 'helper-1')
    const kept = exportConfirmedIdentity(scanned)
    expect(kept.source).toBe('qr')
    const back = importConfirmedIdentity(JSON.parse(JSON.stringify(kept)))
    expect(back.sameKeys(scanned)).toBe(true)
    const owner = generateIdentity()
    const social = await createSocialRecovery({
      accountId: 'me',
      owner,
      generation: 1,
      threshold: 2,
      delaySeconds: DELAY,
      trustees: [back, verified(generateIdentity(), 'h2'), verified(generateIdentity(), 'h3')],
    })
    expect(social.shares).toHaveLength(3)
    // An identity from a tree or an invite was never confirmed, so it cannot be kept either.
    const fromInvite = verifyInviteBinding(
      await unlockInvite(parseInviteFragment(`1.abc.${'A'.repeat(43)}`)),
      {
        accountId: 'x',
        signPublicKey: person.signPublicKey,
        boxPublicKey: person.boxPublicKey,
      },
      inviteBindingMac(await unlockInvite(parseInviteFragment(`1.abc.${'A'.repeat(43)}`)), {
        accountId: 'x',
        signPublicKey: person.signPublicKey,
        boxPublicKey: person.boxPublicKey,
      }),
    )
    expect(errorCode(() => exportConfirmedIdentity(fromInvite))).toBe('unconfirmed-identity')
    expect(errorCode(() => importConfirmedIdentity({ ...kept, source: 'invite' as 'qr' }))).toBe(
      'unconfirmed-identity',
    )
    // And the safety code then turns it into one the owner may seal to.
    const confirmed = confirmSafetyCode(
      fromInvite,
      safetyCode(person.signPublicKey, person.boxPublicKey),
    )
    expect(exportConfirmedIdentity(confirmed).source).toBe('safety-code')
    expect(
      errorCode(() => confirmSafetyCode(fromInvite, '00000 00000 00000 00000 00000 00000')),
    ).toBe('mismatch')
    expect(identityQrText('x', person).startsWith('TAWI')).toBe(true)
    expect(verifyScannedIdentity(identityQrText('x', person)).sameKeys(person)).toBe(true)
  })
})

describe('the link that asks someone to help', () => {
  let ownerKeys: Identity
  beforeAll(() => {
    ownerKeys = generateIdentity()
  })

  test('the helper reads who is asking with the link and the spoken code', async () => {
    const made = await createHelperInvite({
      inviteId: 'help-1',
      ownerAccountId: 'owner-1',
      ownerName: 'Wanjiru Kamau',
      owner: ownerKeys,
    })
    expect(made.spokenCode).toMatch(/^[0-9]{6}$/)
    expect(made.fragment.startsWith('1c.help-1.')).toBe(true)
    const link = parseInviteFragment(made.fragment)
    expect(link.requiresSpokenCode).toBe(true)
    const keys = await unlockInvite(link, made.spokenCode)
    const note = openHelperNote(keys, made.sealedNote)
    expect(note).toMatchObject({ ownerAccountId: 'owner-1', ownerName: 'Wanjiru Kamau' })
    // The owner's keys come from the link, and still need the owner's safety code.
    expect(note.owner.sameKeys(ownerKeys)).toBe(true)
    expect(note.owner.source).toBe('invite')
    expect(errorCode(() => exportConfirmedIdentity(note.owner))).toBe('unconfirmed-identity')
    const confirmed = confirmSafetyCode(
      note.owner,
      safetyCode(ownerKeys.signPublicKey, ownerKeys.boxPublicKey),
    )
    expect(exportConfirmedIdentity(confirmed).source).toBe('safety-code')
  })

  test('a wrong spoken code or a damaged note opens nothing', async () => {
    const made = await createHelperInvite({
      inviteId: 'help-2',
      ownerAccountId: 'owner-1',
      ownerName: 'Wanjiru',
      owner: ownerKeys,
    })
    const wrong = made.spokenCode === '000000' ? '000001' : '000000'
    const keys = await unlockInvite(parseInviteFragment(made.fragment), wrong)
    expect(errorCode(() => openHelperNote(keys, made.sealedNote))).toBe('decrypt-failed')
    const good = await unlockInvite(parseInviteFragment(made.fragment), made.spokenCode)
    for (const bit of [0, 8, 40, made.sealedNote.length * 8 - 1]) {
      expect(errorCode(() => openHelperNote(good, flipBit(made.sealedNote, bit)))).not.toBe(
        'accepted',
      )
    }
    // Another invite's note.
    const other = await createHelperInvite({
      inviteId: 'help-3',
      ownerAccountId: 'owner-1',
      ownerName: 'Wanjiru',
      owner: ownerKeys,
    })
    expect(errorCode(() => openHelperNote(good, other.sealedNote))).toBe('wrong-context')
  })

  test('the helper keys are bound to the link: a server that swapped them fails', async () => {
    const made = await createHelperInvite({
      inviteId: 'help-4',
      ownerAccountId: 'owner-1',
      ownerName: 'Wanjiru',
      owner: ownerKeys,
    })
    const helper = generateIdentity()
    const theirs = await unlockInvite(parseInviteFragment(made.fragment), made.spokenCode)
    const mine = {
      accountId: 'helper-1',
      signPublicKey: helper.signPublicKey,
      boxPublicKey: helper.boxPublicKey,
    }
    const mac = inviteBindingMac(theirs, mine)
    const seen = verifyInviteBinding(made.keys, mine, mac)
    expect(seen.accountId).toBe('helper-1')
    const swapped = generateIdentity()
    expect(
      errorCode(() =>
        verifyInviteBinding(
          made.keys,
          { ...mine, signPublicKey: swapped.signPublicKey, boxPublicKey: swapped.boxPublicKey },
          mac,
        ),
      ),
    ).toBe('bad-signature')
    // The binding alone is not yet something the owner may seal to.
    expect(
      await asyncErrorCode(() =>
        createSocialRecovery({
          accountId: 'owner-1',
          owner: generateIdentity(),
          generation: 1,
          threshold: 2,
          delaySeconds: DELAY,
          trustees: [seen, verified(generateIdentity(), 'a'), verified(generateIdentity(), 'b')],
        }),
      ),
    ).toBe('unconfirmed-identity')
  })
})

describe('a request kept across a reload', () => {
  test('the saved key makes the same words and the same proof', () => {
    const request = createRecoveryRequest()
    const again = recoveryRequestFromSecret(recoveryRequestSecret(request))
    expect(again.publicKey).toEqual(request.publicKey)
    expect(recoveryRequestProof(again)).toEqual(recoveryRequestProof(request))
    expect(recoveryRequestWords(again.publicKey)).toEqual(recoveryRequestWords(request.publicKey))
  })

  test('the copy is not the handle: changing it changes nothing', () => {
    const request = createRecoveryRequest()
    const secret = recoveryRequestSecret(request)
    secret.fill(0)
    expect(recoveryRequestSecret(request).some((byte) => byte !== 0)).toBe(true)
  })

  test('a key of the wrong length is refused', () => {
    expect(errorCode(() => recoveryRequestFromSecret(new Uint8Array(31)))).toBe('invalid-argument')
  })
})

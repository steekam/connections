import { createHash } from 'node:crypto'
import { inspect } from 'node:util'
import { beforeAll, describe, expect, test } from 'vitest'
import { reveal } from '../src/handles'
import { generateIdentity, safetyCode } from '../src/identity'
import {
  type CreateInviteOptions,
  type CreatedInvite,
  createInvite,
  inviteBindingMac,
  inviteSignPublicKey,
  openInvitePayload,
  parseInviteFragment,
  signRedemption,
  unlockInvite,
  verifyInviteBinding,
} from '../src/invite'
import { init } from '../src/sodium'
import { generateDetailsKey, generateTreeKey, wrapTreeKey } from '../src/tree-keys'
import { confirmSafetyCode, verifyNewcomerCode } from '../src/verified-identity'
import { asyncErrorCode, errorCode, expectEveryBitFlipRejected, flipBit, hex } from './helpers'

beforeAll(init)

const logHead = { seq: 4, hash: new Uint8Array(32).fill(4) }

function options(override: Partial<CreateInviteOptions> = {}): CreateInviteOptions {
  return {
    inviteId: 'invite-1',
    mode: 'join',
    role: 'editor',
    inviter: generateIdentity(),
    inviterAccountId: 'account-1',
    treeId: 'tree-1',
    inviterName: 'Wanjiru Kamau',
    treeTitleHint: 'Kamau family',
    logHead,
    ...override,
  }
}

async function redeem(fragment: string, code?: string) {
  return unlockInvite(parseInviteFragment(`#${fragment}`), code)
}

function invitee() {
  const identity = generateIdentity()
  return {
    accountId: 'account-2',
    signPublicKey: identity.signPublicKey,
    boxPublicKey: identity.boxPublicKey,
  }
}

describe('join mode', () => {
  test('the invitee learns the inviter and the inviter can authenticate the invitee', async () => {
    const input = options()
    const created = await createInvite(input)
    expect(created.fragment).toMatch(/^1\.invite-1\.[A-Za-z0-9_-]{43}$/)
    expect(created.spokenCode).toBeUndefined()
    const keys = await redeem(created.fragment)
    expect(hex(created.proofHash)).toBe(createHash('sha256').update(keys.proof).digest('hex'))
    const payload = openInvitePayload(keys, created.sealedPayload)
    expect(payload).toEqual({
      mode: 'join',
      role: 'editor',
      inviterAccountId: 'account-1',
      inviterSignPublicKey: input.inviter.signPublicKey,
      inviterBoxPublicKey: input.inviter.boxPublicKey,
      treeId: 'tree-1',
      inviterName: 'Wanjiru Kamau',
      treeTitleHint: 'Kamau family',
      logHead,
    })
    expect(payload.treeKey).toBeUndefined()
    const newcomer = invitee()
    const tag = inviteBindingMac(keys, newcomer)
    const identity = verifyInviteBinding(created.keys, newcomer, tag)
    expect(identity).toMatchObject({ source: 'invite', accountId: 'account-2' })
    expect(identity.sameKeys(newcomer)).toBe(true)
  })

  test('a server that swaps the invitee’s keys or account is caught', async () => {
    const created = await createInvite(options())
    const newcomer = invitee()
    const tag = inviteBindingMac(await redeem(created.fragment), newcomer)
    const attacker = invitee()
    for (const swapped of [
      { ...newcomer, signPublicKey: attacker.signPublicKey },
      { ...newcomer, boxPublicKey: attacker.boxPublicKey },
      { ...newcomer, accountId: 'account-3' },
    ]) {
      expect(errorCode(() => verifyInviteBinding(created.keys, swapped, tag))).toBe('bad-signature')
    }
    for (let bit = 0; bit < tag.length * 8; bit++) {
      const flipped = flipBit(tag, bit)
      expect(errorCode(() => verifyInviteBinding(created.keys, newcomer, flipped))).toBe(
        'bad-signature',
      )
    }
    expect(errorCode(() => verifyInviteBinding(created.keys, newcomer, tag.slice(1)))).toBe(
      'bad-signature',
    )
    const other = await createInvite(options())
    expect(errorCode(() => verifyInviteBinding(other.keys, newcomer, tag))).toBe('bad-signature')
  })

  test('wrong link, wrong invite and tampering', async () => {
    const created = await createInvite(options())
    const keys = await redeem(created.fragment)
    const sameId = await createInvite(options())
    expect(errorCode(() => openInvitePayload(sameId.keys, created.sealedPayload))).toBe(
      'decrypt-failed',
    )
    const otherId = await createInvite(options({ inviteId: 'invite-2' }))
    expect(errorCode(() => openInvitePayload(otherId.keys, created.sealedPayload))).toBe(
      'wrong-context',
    )
    expectEveryBitFlipRejected(created.sealedPayload, (data) => openInvitePayload(keys, data))
  })

  test('malformed fragments', () => {
    const secret = 'A'.repeat(43)
    for (const [fragment, code] of [
      [`2.invite.${secret}`, 'unsupported-format'],
      ['1.invite', 'malformed'],
      [`1.invite.${secret}.x`, 'malformed'],
      ['1.invite.AAAA', 'malformed'],
      [`1.invite.${'A'.repeat(42)}!`, 'malformed'],
      [`1.in vite.${secret}`, 'invalid-argument'],
    ] as const) {
      expect(errorCode(() => parseInviteFragment(fragment))).toBe(code)
    }
  })
})

describe('a newcomer let in by the code they read out', () => {
  let created: CreatedInvite
  beforeAll(async () => {
    created = await createInvite(options())
  })
  /** What another owner has: the key from the invite record, and the signature from the server. */
  const signedBy = (who: ReturnType<typeof invitee>, keys = created.keys) => ({
    inviteId: created.keys.inviteId,
    invitePublicKey: inviteSignPublicKey(created.keys),
    signature: signRedemption(keys, who),
  })

  test('holds the link: no other key, account, invite or link passes', async () => {
    const newcomer = invitee()
    const attacker = invitee()
    const heard = safetyCode(newcomer.signPublicKey, newcomer.boxPublicKey)
    const refused = (who = newcomer, signed = signedBy(newcomer)) =>
      errorCode(() => verifyNewcomerCode(who, 'tree-1', signed, heard))
    // Signed on the newcomer's own phone, from the link alone.
    const keys = await redeem(created.fragment)
    expect(refused(newcomer, signedBy(newcomer, keys))).toBe('accepted')

    expect(refused({ ...newcomer, accountId: 'account-3' })).toBe('bad-signature')
    expect(refused({ ...newcomer, signPublicKey: attacker.signPublicKey })).toBe('bad-signature')
    expect(refused({ ...newcomer, boxPublicKey: attacker.boxPublicKey })).toBe('bad-signature')
    const other = await createInvite(options())
    expect(refused(newcomer, signedBy(newcomer, other.keys))).toBe('bad-signature')
    expect(refused(newcomer, { ...signedBy(newcomer), inviteId: 'invite-2' })).toBe('bad-signature')
    const { signature } = signedBy(newcomer)
    for (let bit = 0; bit < signature.length * 8; bit++) {
      const tampered = { ...signedBy(newcomer), signature: flipBit(signature, bit) }
      expect(refused(newcomer, tampered)).toBe('bad-signature')
    }
  })

  test('needs the spoken code too, when the invite has one', async () => {
    const spoken = await createInvite(options({ withSpokenCode: true }))
    const wrong = spoken.spokenCode === '000000' ? '000001' : '000000'
    const guessed = await redeem(spoken.fragment, wrong)
    expect(inviteSignPublicKey(guessed)).not.toEqual(inviteSignPublicKey(spoken.keys))
  })

  test('is the holder of those keys, in that tree only', () => {
    const newcomer = invitee()
    const heard = safetyCode(newcomer.signPublicKey, newcomer.boxPublicKey)
    for (const typed of [heard, heard.replaceAll(' ', ''), ` ${heard.replaceAll(' ', '  ')} `]) {
      const identity = verifyNewcomerCode(newcomer, 'tree-1', signedBy(newcomer), typed)
      expect(identity.accountId).toBe('account-2')
      expect(identity.sameKeys(newcomer)).toBe(true)
    }
    const identity = verifyNewcomerCode(newcomer, 'tree-1', signedBy(newcomer), heard)
    expect(errorCode(() => wrapTreeKey(generateTreeKey('tree-2'), identity))).toBe('wrong-context')
  })

  test('a wrong code is refused, whichever digit is wrong', () => {
    const newcomer = invitee()
    const heard = safetyCode(newcomer.signPublicKey, newcomer.boxPublicKey).replaceAll(' ', '')
    const refused = (typed: string) =>
      errorCode(() => verifyNewcomerCode(newcomer, 'tree-1', signedBy(newcomer), typed))
    for (let i = 0; i < heard.length; i++) {
      const wrong = (Number(heard[i]) + 1) % 10
      expect(refused(heard.slice(0, i) + wrong + heard.slice(i + 1))).toBe('mismatch')
    }
    for (const typed of ['', heard.slice(0, 29), `${heard}0`]) {
      expect(refused(typed)).toBe('mismatch')
    }
  })

  test('a server that swaps either key is refused', () => {
    const newcomer = invitee()
    const attacker = invitee()
    const heard = safetyCode(newcomer.signPublicKey, newcomer.boxPublicKey)
    for (const swapped of [
      { ...newcomer, signPublicKey: attacker.signPublicKey },
      { ...newcomer, boxPublicKey: attacker.boxPublicKey },
      { ...attacker, accountId: newcomer.accountId },
    ]) {
      // Even one who holds the link, and so can sign them.
      const signed = signedBy(swapped)
      expect(errorCode(() => verifyNewcomerCode(swapped, 'tree-1', signed, heard))).toBe('mismatch')
    }
  })

  test('typing the code again does not make it a confirmed identity', () => {
    const newcomer = invitee()
    const heard = safetyCode(newcomer.signPublicKey, newcomer.boxPublicKey)
    const admitted = verifyNewcomerCode(newcomer, 'tree-1', signedBy(newcomer), heard)
    expect(errorCode(() => confirmSafetyCode(admitted, heard))).toBe('unconfirmed-identity')
  })
})

describe('handles', () => {
  test('printing or serialising the keys does not leak the proof', async () => {
    const { keys } = await createInvite(options())
    const printed = `${JSON.stringify(keys)} ${inspect(keys, { showHidden: true, depth: 5 })}`
    expect(printed).not.toContain(Array.from(keys.proof.subarray(0, 6)).join(','))
    expect(printed).not.toContain(Array.from(keys.proof.subarray(0, 6)).join(', '))
  })

  test('disposing the link while the code is stretched cannot weaken the keys', async () => {
    const created = await createInvite(options({ withSpokenCode: true }))
    const link = parseInviteFragment(created.fragment)
    const pending = unlockInvite(link, created.spokenCode)
    link.dispose()
    expect((await pending).proof).toEqual(created.keys.proof)
  })
})

describe('view mode', () => {
  test('carries the tree key and the viewer role only', async () => {
    const treeKey = generateTreeKey('tree-1', 3)
    const created = await createInvite(options({ mode: 'view', role: 'viewer', treeKey, logHead }))
    const payload = openInvitePayload(await redeem(created.fragment), created.sealedPayload)
    expect(payload.mode).toBe('view')
    expect(payload.treeKey).toMatchObject({ treeId: 'tree-1', epoch: 3 })
    expect(reveal(payload.treeKey!)).toEqual(reveal(treeKey))
    expect(payload.detailsKey).toBeUndefined()
    expect(payload.logHead).toEqual(logHead)
  })

  test('carries the details key only when the share includes living people details', async () => {
    const treeKey = generateTreeKey('tree-1', 3)
    const detailsKey = generateDetailsKey('tree-1', 3)
    const input = options({ mode: 'view', role: 'viewer', treeKey, detailsKey, logHead })
    const created = await createInvite(input)
    const payload = openInvitePayload(await redeem(created.fragment), created.sealedPayload)
    expect(payload.detailsKey).toMatchObject({ scope: 'details', treeId: 'tree-1', epoch: 3 })
    expect(reveal(payload.detailsKey!)).toEqual(reveal(detailsKey))
    expect(reveal(payload.detailsKey!)).not.toEqual(reveal(payload.treeKey!))
  })

  test('refuses keys of another tree, epoch or scope', async () => {
    const treeKey = generateTreeKey('tree-1', 3)
    const view = { mode: 'view', role: 'viewer', logHead } as const
    for (const bad of [
      options({ ...view, treeKey: generateTreeKey('tree-2') }),
      options({ ...view, treeKey: generateDetailsKey('tree-1') }),
      options({ ...view, treeKey, detailsKey: generateDetailsKey('tree-1', 2) }),
      options({ ...view, treeKey, detailsKey: generateTreeKey('tree-1', 3) }),
      options({ detailsKey: generateDetailsKey('tree-1') }),
    ]) {
      expect(await asyncErrorCode(() => createInvite(bad))).toBe('invalid-argument')
    }
  })

  test('refuses writing roles, a missing key, and a key in join mode', async () => {
    const treeKey = generateTreeKey('tree-1')
    for (const bad of [
      options({ mode: 'view', role: 'editor', treeKey }),
      options({ mode: 'view', role: 'viewer' }),
      options({ treeKey }),
    ]) {
      expect(await asyncErrorCode(() => createInvite(bad))).toBe('invalid-argument')
    }
  })
})

describe('spoken safety code', () => {
  test('is needed in addition to the link', { timeout: 20_000 }, async () => {
    const created = await createInvite(options({ withSpokenCode: true }))
    const code = created.spokenCode!
    expect(code).toMatch(/^\d{6}$/)
    expect(created.fragment.startsWith('1c.')).toBe(true)
    const keys = await redeem(created.fragment, `${code.slice(0, 3)} ${code.slice(3)}`)
    expect(openInvitePayload(keys, created.sealedPayload).inviterName).toBe('Wanjiru Kamau')

    const wrongCode = code === '000000' ? '000001' : '000000'
    const wrong = await redeem(created.fragment, wrongCode)
    expect(wrong.proof).not.toEqual(keys.proof)
    expect(errorCode(() => openInvitePayload(wrong, created.sealedPayload))).toBe('decrypt-failed')

    // Dropping the flag from the link does not remove the need for the code.
    const stripped = await redeem(created.fragment.replace(/^1c/, '1'))
    expect(stripped.proof).not.toEqual(keys.proof)
    expect(errorCode(() => openInvitePayload(stripped, created.sealedPayload))).toBe(
      'wrong-context',
    )
    expect(await asyncErrorCode(() => redeem(created.fragment))).toBe('invalid-argument')
    expect(await asyncErrorCode(() => redeem(created.fragment, '12345'))).toBe('invalid-argument')
  })
})

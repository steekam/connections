import { createHash } from 'node:crypto'
import { beforeAll, describe, expect, test } from 'vitest'
import { reveal } from '../src/handles'
import { generateIdentity } from '../src/identity'
import {
  type CreateInviteOptions,
  createInvite,
  inviteBindingMac,
  openInvitePayload,
  parseInviteFragment,
  unlockInvite,
  verifyInviteBinding,
} from '../src/invite'
import { init } from '../src/sodium'
import { generateTreeKey } from '../src/tree-keys'
import { asyncErrorCode, errorCode, expectEveryBitFlipRejected, flipBit, hex } from './helpers'

beforeAll(init)

function options(override: Partial<CreateInviteOptions> = {}): CreateInviteOptions {
  return {
    inviteId: 'invite-1',
    mode: 'join',
    role: 'editor',
    inviter: generateIdentity(),
    inviterAccountId: 'account-1',
    inviterName: 'Wanjiru Kamau',
    treeTitleHint: 'Kamau family',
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
      inviterName: 'Wanjiru Kamau',
      treeTitleHint: 'Kamau family',
    })
    expect(payload.treeKey).toBeUndefined()
    const newcomer = invitee()
    const tag = inviteBindingMac(keys, newcomer)
    expect(verifyInviteBinding(created.keys, newcomer, tag)).toBe(true)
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
      expect(verifyInviteBinding(created.keys, swapped, tag)).toBe(false)
    }
    for (let bit = 0; bit < tag.length * 8; bit++) {
      expect(verifyInviteBinding(created.keys, newcomer, flipBit(tag, bit))).toBe(false)
    }
    expect(verifyInviteBinding(created.keys, newcomer, tag.slice(1))).toBe(false)
    const other = await createInvite(options())
    expect(verifyInviteBinding(other.keys, newcomer, tag)).toBe(false)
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

describe('view mode', () => {
  test('carries the tree key and the viewer role only', async () => {
    const treeKey = generateTreeKey('tree-1', 3)
    const created = await createInvite(options({ mode: 'view', role: 'viewer', treeKey }))
    const payload = openInvitePayload(await redeem(created.fragment), created.sealedPayload)
    expect(payload.mode).toBe('view')
    expect(payload.treeKey).toMatchObject({ treeId: 'tree-1', epoch: 3 })
    expect(reveal(payload.treeKey!)).toEqual(reveal(treeKey))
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

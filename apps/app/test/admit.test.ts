/** Letting in someone another phone invited, when the server is not telling the truth. */
import { init, safetyCode } from '@tawi/crypto'
import { createDevice, createFakeServer, createFamily, type Device } from '@tawi/sync/testing'
import { beforeAll, expect, test, vi } from 'vitest'
import { approveByCode } from '../src/sharing/invites'

const TREE = '00000000000000000000000TRE'
const phone = vi.hoisted(() => ({ sync: undefined as unknown, sent: 0 }))

vi.mock('../src/account/api', () => ({
  refusal: () => undefined,
  api: async () => {
    phone.sent++
  },
}))
vi.mock('../src/account/account', () => ({
  ensureSession: async () => {},
  signer: () => ({}),
}))
vi.mock('../src/state/family', () => ({ deviceRecord: () => ({ treeId: TREE }) }))
vi.mock('../src/sharing/live', () => ({
  engine: async () => ({ membership: (phone.sync as Device).membership }),
}))

beforeAll(init)

test('keys a member already holds are not let in under a second account', async () => {
  const server = createFakeServer(TREE)
  const members = await createFamily(server, TREE)
  const device = await createDevice(server, members, members.owner)
  phone.sync = device
  const { identity } = (await device.membership.refresh()).view.members()[0]!
  const again = {
    accountId: 'another-account',
    signPublicKey: identity.signPublicKey,
    boxPublicKey: identity.boxPublicKey,
  }

  await expect(
    approveByCode(
      { inviteId: 'invite-1', role: 'viewer', keys: again },
      safetyCode(identity.signPublicKey, identity.boxPublicKey),
    ),
  ).rejects.toThrow('already-a-member')
  expect(phone.sent).toBe(0)
})

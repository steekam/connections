/** Letting in someone another phone invited, when the server is not telling the truth. */
import { createInvite, init, safetyCode } from '@tawi/crypto'
import {
  createDevice,
  createFakeServer,
  createFamily,
  person,
  sync,
  type Device,
  type Person,
} from '@tawi/sync/testing'
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import type { PendingJoin } from '../src/data/tree-repo'
import { encodeRecord } from '../src/data/sync-codec'
import {
  approveByCode,
  askToJoin,
  cancelInvite,
  invite,
  othersNewcomers,
} from '../src/sharing/invites'

type Row = {
  inviteId: string
  accountId: string
  signPk: Uint8Array
  boxPk: Uint8Array
  role: 'owner' | 'editor' | 'viewer'
  signature: Uint8Array | null
}

const TREE = '00000000000000000000000TRE'
const DAY = 24 * 60 * 60 * 1000

/** Whoever is using the app now, and what their phone remembers. */
const phone = vi.hoisted(() => ({
  who: undefined as unknown,
  sync: undefined as unknown,
  record: {},
}))
/** What the server lists as waiting, and who got in. */
const server = vi.hoisted(() => ({
  waiting: [] as unknown[],
  sent: undefined as Uint8Array | undefined,
  admitted: [] as string[],
  append: (_entry: Uint8Array) => {},
}))
const names = vi.hoisted(() => new Map<string, string>())

const device = () => phone.sync as Device

vi.mock('../src/account/api', () => ({
  refusal: () => undefined,
  api: async (call: (client: unknown) => Promise<unknown>) =>
    call({
      trees: { newcomers: async () => server.waiting },
      invites: {
        create: async () => {},
        revoke: async () => {},
        redeem: async ({ payload }: { payload: { signature?: Uint8Array } }) => {
          server.sent = payload.signature
          return { status: 'pending' }
        },
        decide: async (request: {
          params: { accountId: string }
          payload: { logEntry: Uint8Array }
        }) => {
          server.admitted.push(request.params.accountId)
          server.append(request.payload.logEntry)
        },
      },
    }),
}))
vi.mock('../src/account/account', () => ({
  ensureSession: async () => {},
  signer: () => ({
    accountId: (phone.who as Person).accountId,
    ...(phone.sync ? device().phone : {}),
  }),
  myIdentity: () => {
    const { signPublicKey, boxPublicKey } = (phone.who as Person).identity
    return { signPublicKey, boxPublicKey, dispose: () => {} }
  },
}))
vi.mock('../src/state/family', () => ({
  currentDevice: () => phone.record,
  deviceRecord: () => phone.record,
  family: () => undefined,
  updateDevice: (patch: object) => Object.assign(phone.record, patch),
}))
vi.mock('../src/sharing/live', () => ({
  engine: async () => ({ replica: device().replica, membership: device().membership }),
  members: () => [],
  setMemberName: (accountId: string, name: string) => names.set(accountId, name),
}))

const uses = (held: Device) => {
  phone.who = held.who
  phone.sync = held
  phone.record = { treeId: TREE, shared: true, name: 'Someone', invites: [] }
}

/** A family with two owners, Amina and Wanjiru, and an editor, Juma. */
const setUp = async () => {
  const tree = createFakeServer(TREE)
  server.append = (entry) => tree.append(entry)
  const family = await createFamily(tree, TREE)
  const [wanjiruHerself, jumaHimself] = [person(), person()]
  await family.add(wanjiruHerself, 'owner')
  await family.add(jumaHimself, 'editor')
  const amina = await createDevice(tree, family, family.owner)
  const wanjiru = await createDevice(tree, family, wanjiruHerself)
  const juma = await createDevice(tree, family, jumaHimself)
  const everyone = [amina, wanjiru, juma]
  await sync(tree, ...everyone)
  return { tree, family, amina, wanjiru, juma, settle: () => sync(tree, ...everyone) }
}

const inviteChege = async (from: Device, settle: () => Promise<void>) => {
  uses(from)
  const making = invite({ name: 'Chege', role: 'viewer', withSpokenCode: false })
  await vi.waitUntil(() => from.replica.outbox().length > 0)
  await settle()
  return making
}

/** Chege opens the link on his phone and asks to join. What an honest server then lists. */
const redeem = async (link: { id: string; fragment: string }, who = person()) => {
  phone.who = who
  phone.sync = undefined
  phone.record = {}
  await askToJoin({ fragment: link.fragment } as PendingJoin)
  const { signPublicKey, boxPublicKey } = who.identity
  const row: Row = {
    inviteId: link.id,
    accountId: who.accountId,
    signPk: signPublicKey,
    boxPk: boxPublicKey,
    role: 'viewer',
    signature: server.sent!,
  }
  return { row, code: safetyCode(signPublicKey, boxPublicKey) }
}

const offered = async (to: Device, row: Row) => {
  uses(to)
  server.waiting = [row]
  return (await othersNewcomers())[0]
}

/** Not offered, and not let in either by a phone that still shows the card. */
const expectRefused = async (by: Device, row: Row, code: string) => {
  const newcomer = await offered(by, row)
  expect(newcomer?.invited).toBeUndefined()
  await expect(approveByCode(newcomer!, code)).rejects.toThrow('not-invited')
  expect(server.admitted).toEqual([])
}

beforeAll(init)
beforeEach(() => {
  server.waiting = []
  server.admitted = []
  names.clear()
})
afterEach(() => vi.restoreAllMocks())

test('someone an owner invited gets in with the role that owner chose, under their name', async () => {
  const { amina, wanjiru, settle } = await setUp()
  const link = await inviteChege(amina, settle)
  const { row, code } = await redeem(link)

  const newcomer = await offered(wanjiru, row)
  expect(newcomer?.invited).toMatchObject({ name: 'Chege', role: 'viewer' })
  const wrong = code.slice(0, -1) + ((Number(code.at(-1)) + 1) % 10)
  await expect(approveByCode(newcomer!, wrong)).rejects.toMatchObject({ code: 'mismatch' })
  await approveByCode(newcomer!, code)

  const member = wanjiru.membership.current().view.member(row.accountId)
  expect(member).toMatchObject({ role: 'viewer', details: false })
  expect(names.get(row.accountId)).toBe('Chege')
  // A server that still lists them is not believed.
  expect(await offered(wanjiru, row)).toBeUndefined()
})

test('the link is shown only once the other owners can learn of it', async () => {
  const { amina, settle } = await setUp()
  uses(amina)
  let shown = false
  const making = invite({ name: 'Chege', role: 'viewer', withSpokenCode: false })
  void making.then(() => (shown = true))
  await vi.waitUntil(() => amina.replica.outbox().length > 0)
  await new Promise((resolve) => setTimeout(resolve, 600))
  expect(shown).toBe(false)
  await settle()
  expect((await making).onlyHere).toBeUndefined()
})

test('with no way to reach the other owners, the link is still shown, and says so', async () => {
  const { amina } = await setUp()
  uses(amina)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  const making = invite({ name: 'Chege', role: 'viewer', withSpokenCode: false })
  await vi.waitUntil(() => amina.replica.outbox().length > 0)
  const later = Date.now() + 60_000
  vi.spyOn(Date, 'now').mockReturnValue(later)

  const made = await making
  expect(made.onlyHere).toBe(true)
  expect(phone.record).toMatchObject({ invites: [{ id: made.id }] })
})

test('an invite nobody told this phone about', async () => {
  const { wanjiru } = await setUp()
  const strangers = await createInvite({
    inviteId: 'invite-1',
    mode: 'join',
    role: 'viewer',
    inviter: wanjiru.who.identity,
    inviterAccountId: wanjiru.who.accountId,
    treeId: TREE,
    inviterName: '',
    treeTitleHint: '',
    logHead: wanjiru.membership.current().view.head,
  })
  const { row, code } = await redeem({ id: 'invite-1', fragment: strangers.fragment })
  await expectRefused(wanjiru, row, code)
})

test('a record posted by an editor', async () => {
  const { wanjiru, juma, settle } = await setUp()
  const link = await inviteChege(juma, settle)
  const { row, code } = await redeem(link)
  await expectRefused(wanjiru, row, code)
})

test('another role than the owner chose', async () => {
  const { amina, wanjiru, settle } = await setUp()
  const { row, code } = await redeem(await inviteChege(amina, settle))
  await expectRefused(wanjiru, { ...row, role: 'owner' }, code)
})

test('an invite that was cancelled, even while its card is open', async () => {
  const { amina, wanjiru, settle } = await setUp()
  const link = await inviteChege(amina, settle)
  const { row, code } = await redeem(link)
  const before = await offered(wanjiru, row)
  expect(before?.invited).toBeDefined()

  uses(amina)
  await cancelInvite(link.id)
  await settle()
  await expectRefused(wanjiru, row, code)
  await expect(approveByCode(before!, code)).rejects.toThrow('not-invited')
})

test('an editor cannot cancel what an owner invited', async () => {
  const { amina, wanjiru, juma, settle } = await setUp()
  const link = await inviteChege(amina, settle)
  const { row } = await redeem(link)
  await juma.replica.sendInbox(encodeRecord({ type: 'invite-closed', inviteId: link.id }), true)
  await settle()
  expect((await offered(wanjiru, row))?.invited).toBeDefined()
})

test('an invite that has run out', async () => {
  const { amina, wanjiru, settle } = await setUp()
  const { row, code } = await redeem(await inviteChege(amina, settle))
  const later = Date.now() + 8 * DAY
  vi.spyOn(Date, 'now').mockReturnValue(later)
  await expectRefused(wanjiru, row, code)
})

test('a newcomer whose signature is missing or comes from another link', async () => {
  const { amina, wanjiru, settle } = await setUp()
  const link = await inviteChege(amina, settle)
  const other = await inviteChege(amina, settle)
  const chege = person()
  const { row: elsewhere } = await redeem(other, chege)
  const { row, code } = await redeem(link, chege)
  await expectRefused(wanjiru, { ...row, signature: null }, code)
  await expectRefused(wanjiru, { ...row, signature: elsewhere.signature }, code)
})

test("a newcomer's keys filed under another account", async () => {
  const { amina, wanjiru, settle } = await setUp()
  const { row, code } = await redeem(await inviteChege(amina, settle))
  await expectRefused(wanjiru, { ...row, accountId: person().accountId }, code)
})

test('someone let in once cannot use the invite again after they are taken out', async () => {
  const { family, amina, wanjiru, settle } = await setUp()
  const { row, code } = await redeem(await inviteChege(amina, settle))
  await approveByCode((await offered(wanjiru, row))!, code)
  await settle()
  await amina.membership.refresh()
  await wanjiru.membership.refresh()
  const refused = await family.rotate([{ type: 'member-removed', accountId: row.accountId }], amina)
  expect(refused).toBeUndefined()
  await settle()
  server.admitted = []
  await expectRefused(amina, row, code)
})

test('a record signed with the keys an owner lost, after they were invited again', async () => {
  const { family, amina, wanjiru, settle } = await setUp()
  // Wanjiru's phone is stolen, and the thief makes an invite on it.
  const { row, code } = await redeem(await inviteChege(wanjiru, settle))
  expect((await offered(amina, row))?.invited).toBeDefined()

  const { accountId } = wanjiru.who
  expect(await family.rotate([{ type: 'member-removed', accountId }], amina)).toBeUndefined()
  await family.add({ accountId, identity: person().identity }, 'owner')
  await amina.membership.refresh()
  await expectRefused(amina, row, code)
})

test('keys a member already holds are not let in under a second account', async () => {
  const { amina, wanjiru, settle } = await setUp()
  const link = await inviteChege(amina, settle)
  // Someone with the link, whose phone holds the keys of a member.
  const again = { accountId: person().accountId, identity: amina.who.identity }
  const { row, code } = await redeem(link, again)
  expect(await offered(wanjiru, row)).toBeUndefined()

  const { accountId, signPk, boxPk, signature, inviteId, role } = row
  const keys = { accountId, signPublicKey: signPk, boxPublicKey: boxPk }
  await expect(
    approveByCode({ inviteId, role, keys, signature, invited: undefined }, code),
  ).rejects.toThrow('already-a-member')
  expect(server.admitted).toEqual([])
})

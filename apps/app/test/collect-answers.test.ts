// A keeper's phones collecting what a relative sent. The phones sync through the engine's fake
// server; the drop box is a stand-in that keeps what the Worker keeps.
import {
  deriveVaultKey,
  generateUserMasterKey,
  init,
  parseFormLink,
  sealFormAnswer,
  type UserMasterKey,
} from '@tawi/crypto'
import {
  addParentLink,
  addPerson,
  createPerson,
  newId,
  parentLink,
  personName,
  randomIds,
  type AccountId,
  type MediaAsset,
  type PersonId,
  type Step,
  type SuggestionView,
} from '@tawi/domain'
import { createDevice, createFakeServer, createFamily, sync, type Device } from '@tawi/sync/testing'
import { Result } from 'effect'
import { beforeAll, beforeEach, expect, test, vi } from 'vitest'
import type { DeviceRecord } from '../src/data/tree-repo'
import { portraitOf } from '../src/photos/portrait'

type Answer = { id: string; linkId: string; sealed: Uint8Array }

const dropBox = vi.hoisted(() => ({
  online: true,
  downloads: 0,
  records: new Map<string, Uint8Array>(),
  answers: [] as { id: string; linkId: string; sealed: Uint8Array }[],
}))
/** The phone in the keeper's hand: its sync engine, and what it has stored about itself. */
const phone = vi.hoisted(() => ({
  sync: undefined as unknown,
  record: undefined as unknown,
  umk: undefined as unknown,
}))

const engineOf = () => phone.sync as Device
const recordOf = () => phone.record as DeviceRecord

// One copy of the crypto module however often the app is reopened: its key handles belong to it.
const cryptoModule = vi.hoisted(() => ({ loaded: undefined as unknown }))
vi.mock('@tawi/crypto', async (original) => (cryptoModule.loaded ??= await original()))
vi.mock('../src/account/api', () => ({
  refusal: (error: { _tag?: string }) => error._tag,
  api: async (call: (client: unknown) => Promise<unknown>) => {
    if (!dropBox.online) throw new Error('offline')
    return call({
      forms: {
        create: async ({ payload }: { payload: { id: string; record: Uint8Array } }) => {
          dropBox.records.set(payload.id, payload.record)
          return { expiresAt: Date.now() + 1_000_000 }
        },
        collect: async () => {
          dropBox.downloads++
          return dropBox.answers.map((answer: Answer) => ({
            ...answer,
            receivedAt: 0,
            record: dropBox.records.get(answer.linkId) ?? null,
          }))
        },
        waiting: async () => dropBox.answers.map((answer: Answer) => answer.id),
        deleteAnswer: async ({ params }: { params: { answerId: string } }) => {
          dropBox.answers = dropBox.answers.filter((answer) => answer.id !== params.answerId)
        },
      },
    })
  },
}))
vi.mock('../src/config', async (original) => ({ ...(await original<object>()), PHOTOS: true }))
vi.mock('../src/account/account', () => ({
  ensureSession: async () => {},
  signer: () => ({ accountId: engineOf().who.accountId }),
  vaultKey: () => deriveVaultKey(phone.umk as UserMasterKey, engineOf().who.accountId),
}))
vi.mock('../src/state/family', () => ({
  db: {},
  familyVault: () => ({}),
  currentDevice: recordOf,
  deviceRecord: recordOf,
  currentState: () => engineOf().state(),
  updateDevice: (patch: Partial<DeviceRecord>) => {
    // As the phone stores it: a copy that survives the app being closed.
    phone.record = JSON.parse(JSON.stringify({ ...recordOf(), ...patch }))
  },
  change: (_message: string, step: Step) => {
    const result = step(engineOf().state())
    if (Result.isSuccess(result)) engineOf().edit(() => result)
    return result
  },
}))
vi.mock('../src/sharing/live', () => ({
  engine: async () => ({ replica: engineOf().replica, membership: engineOf().membership }),
}))
vi.mock('../src/data/sync-store', () => ({ createSyncStore: () => engineOf().store }))
vi.mock('../src/sharing/invites', () => ({ publishFamily: async () => {} }))

const TREE = '00000000000000000000000TRE'
const ANCHOR = '01JQ7ANCH0R000000000000000' as PersonId

/** The app freshly opened: nothing held in memory. */
const openApp = async () => {
  vi.resetModules()
  return {
    ...(await import('../src/sharing/answers')),
    ...(await import('../src/sharing/forms')),
    ...(await import('../src/sharing/watch-answers')),
  }
}

const family = async () => {
  const server = createFakeServer(TREE)
  const members = await createFamily(server, TREE)
  const newPhone = async () => {
    const device = await createDevice(server, members, members.owner)
    return {
      device,
      record: { accountId: members.owner.accountId, treeId: TREE, recent: [], hidden: [] },
    }
  }
  return { server, newPhone }
}

const pickUp = (held: { device: Device; record: object }) => {
  phone.sync = held.device
  phone.record = held.record
}

/** The relative, who has only the link. */
const answer = (url: string, said: object) => {
  const [linkId] = [...dropBox.records.keys()]
  const link = parseFormLink(url.slice(url.indexOf('#')))
  dropBox.answers.push({ id: 'answer-1', linkId: linkId!, sealed: sealFormAnswer(link, said) })
}

const joseph = {
  from: 'Njeri Kamau',
  people: [{ key: 'a', name: 'Joseph Kamau' }],
  unions: [{ partners: ['anchor', 'a'] }],
}

beforeAll(async () => {
  await init()
  vi.stubGlobal('window', { location: { origin: 'https://tawi.test' } })
})
beforeEach(() => {
  dropBox.online = true
  dropBox.downloads = 0
  dropBox.records.clear()
  dropBox.answers = []
  phone.umk = generateUserMasterKey()
})

test('a second phone collects, and the answer hangs from the person the link was about', async () => {
  const { newPhone } = await family()
  pickUp(await newPhone())
  const url = await (await openApp()).askTheirSide(ANCHOR)
  answer(url, joseph)

  // The keeper's other phone, which never saw the link being made.
  pickUp(await newPhone())
  const { waiting } = await (await openApp()).collectAnswers()

  expect(waiting).toHaveLength(1)
  const union = waiting[0]!.suggestion.changes.find((change) => change.op === 'addUnion')!
  expect([union.draft.partnerA, union.draft.partnerB]).toContain(ANCHOR)
}, 20_000)

test('stopping before the inbox has the suggestion loses nothing and makes no second one', async () => {
  const { server, newPhone } = await family()
  const mine = await newPhone()
  pickUp(mine)
  const url = await (await openApp()).askTheirSide(ANCHOR)
  answer(url, joseph)

  // Collected and queued, but the phone has not reached the family's sync server.
  const first = await (await openApp()).collectAnswers()
  expect(first.waiting).toHaveLength(1)
  expect(dropBox.answers.map((a) => a.id)).toEqual(['answer-1'])

  // The app is closed there and opened again.
  const second = await (await openApp()).collectAnswers()
  expect(second.waiting.map((view) => view.suggestion)).toEqual([first.waiting[0]!.suggestion])
  expect(dropBox.answers.map((a) => a.id)).toEqual(['answer-1'])

  await sync(server, mine.device)
  const third = await (await openApp()).collectAnswers()

  expect(third.waiting.map((view) => view.suggestion.id)).toEqual([first.waiting[0]!.suggestion.id])
  expect(dropBox.answers).toEqual([])
  // Gone from the drop box, it is still there to review.
  expect((await (await openApp()).collectAnswers()).waiting).toHaveLength(1)
}, 30_000)

test('what was collected still shows with no connection at all', async () => {
  const { newPhone } = await family()
  pickUp(await newPhone())
  const url = await (await openApp()).askTheirSide(ANCHOR)
  answer(url, joseph)
  await (await openApp()).collectAnswers()

  dropBox.online = false
  const { waiting } = await (await openApp()).collectAnswers()

  expect(waiting.map((view) => view.suggestion.evidence?.name)).toEqual(['Njeri Kamau'])
}, 20_000)

test('an answer turned down before the inbox confirmed it is not offered again', async () => {
  const { server, newPhone } = await family()
  const mine = await newPhone()
  pickUp(mine)
  const url = await (await openApp()).askTheirSide(ANCHOR)
  answer(url, joseph)
  const app = await openApp()
  const [view] = (await app.collectAnswers()).waiting
  expect(await app.answerSuggestion(view!, false, '')).toBe('done')

  expect((await (await openApp()).collectAnswers()).waiting).toEqual([])
  await sync(server, mine.device)
  expect((await (await openApp()).collectAnswers()).waiting).toEqual([])
  expect(dropBox.answers).toEqual([])
}, 30_000)

/** Mary, and Joseph with his parents Peter and Grace and his sister Ann. */
const addJosephsFamily = (device: Device): PersonId => {
  const [joseph, peter, grace] = ['Joseph', 'Peter', 'Grace', 'Mary', 'Ann'].map((given) => {
    const person = createPerson({
      names: [personName({ given, family: 'Kamau' })],
      createdBy: device.who.accountId as AccountId,
      createdAt: '2026-01-01T00:00:00.000Z',
    })
    device.edit((state) => addPerson(state, person))
    return person.id
  })
  for (const parent of [peter!, grace!]) {
    const link = parentLink(joseph!, parent, { id: randomIds.next('parentLink') })
    device.edit((state) => addParentLink(state, link))
  }
  return joseph!
}

test('an answer giving someone a third and fourth parent changes nothing and says why', async () => {
  const { newPhone } = await family()
  const mine = await newPhone()
  pickUp(mine)
  const josephId = addJosephsFamily(mine.device)
  const url = await (await openApp()).askTheirSide(josephId)
  answer(url, {
    from: 'Mary Kamau',
    people: [
      { key: 's', name: 'Samuel Kamau' },
      { key: 'r', name: 'Ruth Kamau' },
      { key: 'z', name: 'Zed Kamau' },
    ],
    children: [
      { child: 'anchor', parents: ['s', 'r'] },
      { child: 'z', parents: ['anchor'] },
    ],
  })
  const app = await openApp()
  const [view] = (await app.collectAnswers()).waiting
  const everyChange = view!.suggestion.changes.map((_, index) => index)

  expect(await app.answerSuggestion(view!, everyChange, 'Added.')).toEqual({
    reason: 'Joseph already has two parents.',
  })
  expect(Object.keys(mine.device.state().persons)).toHaveLength(5)
  expect((await app.collectAnswers()).waiting).toHaveLength(1)
}, 30_000)

const everyChange = (view: SuggestionView) => view.suggestion.changes.map((_, index) => index)

test('an answer reviewed offline, after the inbox had it, is not offered again', async () => {
  const { server, newPhone } = await family()
  const mine = await newPhone()
  pickUp(mine)
  const url = await (await openApp()).askTheirSide(ANCHOR)
  answer(url, joseph)
  await (await openApp()).collectAnswers()
  await sync(server, mine.device)
  const app = await openApp()
  const [view] = (await app.collectAnswers()).waiting

  dropBox.online = false
  expect(await app.answerSuggestion(view!, false, '')).toBe('done')

  expect((await (await openApp()).collectAnswers()).waiting).toEqual([])
}, 30_000)

test('what one phone decided, the other cannot decide again', async () => {
  const { server, newPhone } = await family()
  const first = await newPhone()
  const second = await newPhone()
  pickUp(first)
  const url = await (await openApp()).askTheirSide(ANCHOR)
  answer(url, joseph)
  await (await openApp()).collectAnswers()
  await sync(server, first.device)
  await sync(server, second.device)

  // The second phone has the answer on screen while the first turns it down.
  pickUp(second)
  const onSecond = await openApp()
  const [shown] = (await onSecond.collectAnswers()).waiting
  const secondRecord = phone.record as object
  pickUp(first)
  const onFirst = await openApp()
  const [view] = (await onFirst.collectAnswers()).waiting
  expect(await onFirst.answerSuggestion(view!, false, '')).toBe('done')
  await sync(server, first.device)
  await sync(server, second.device)

  pickUp({ device: second.device, record: secondRecord })
  expect(await onSecond.answerSuggestion(shown!, everyChange(shown!), 'Added.')).toBe('refused')
  expect(second.device.state().persons).toEqual({})
}, 30_000)

test('a review that could not be posted is not asked again, and reaches the other phone', async () => {
  const { server, newPhone } = await family()
  const mine = await newPhone()
  const other = await newPhone()
  pickUp(mine)
  const url = await (await openApp()).askTheirSide(ANCHOR)
  answer(url, joseph)
  await (await openApp()).collectAnswers()
  await sync(server, mine.device)
  const app = await openApp()
  const [view] = (await app.collectAnswers()).waiting

  vi.spyOn(mine.device.replica, 'sendInbox').mockRejectedValueOnce(new Error('storage full'))
  await expect(app.answerSuggestion(view!, false, '')).rejects.toThrow('storage full')

  expect((await (await openApp()).collectAnswers()).waiting).toEqual([])
  await sync(server, mine.device)
  await sync(server, other.device)
  pickUp(other)
  expect((await (await openApp()).collectAnswers()).waiting).toEqual([])
}, 30_000)

test('Home downloads answers only when one has arrived since it last did', async () => {
  const { newPhone } = await family()
  pickUp(await newPhone())
  const url = await (await openApp()).askTheirSide(ANCHOR)
  answer(url, joseph)
  const app = await openApp()
  const names = async () =>
    (await app.lookForAnswers()).waiting.map((view) => view.suggestion.evidence?.name).sort()

  expect(await names()).toEqual(['Njeri Kamau'])
  expect(await names()).toEqual(['Njeri Kamau'])
  expect(dropBox.downloads).toBe(1)

  const { linkId } = dropBox.answers[0]!
  const link = parseFormLink(url.slice(url.indexOf('#')))
  const sealed = sealFormAnswer(link, { ...joseph, from: 'Peter Kamau' })
  dropBox.answers.push({ id: 'answer-2', linkId, sealed })

  expect(await names()).toEqual(['Njeri Kamau', 'Peter Kamau'])
  expect(await names()).toEqual(['Njeri Kamau', 'Peter Kamau'])
  expect(dropBox.downloads).toBe(2)
}, 30_000)

test('an answer with a photo reaches the family only once the link maker decides', async () => {
  const { server, newPhone } = await family()
  const mine = await newPhone()
  pickUp(mine)
  const url = await (await openApp()).askTheirSide(ANCHOR)
  answer(url, { ...joseph, photos: [{ of: 'a', id: 'photo-1', hash: 'h' }] })
  await (await openApp()).collectAnswers()
  await sync(server, mine.device)
  // Nothing in the inbox, so no other keeper can decide on it and lose the photo.
  expect((await mine.device.store.load()).inbox).toEqual([])

  // The keeper's other phone, which finds it in the drop box too.
  const other = await newPhone()
  await sync(server, other.device)
  pickUp(other)
  const app = await openApp()
  const [view] = (await app.collectAnswers()).waiting
  expect(dropBox.answers).toHaveLength(1)
  const added = view!.suggestion.changes.find((change) => change.op === 'addPerson')!
  const personId = added.draft.id
  expect(view!.photos).toMatchObject([{ personId, id: 'photo-1', hash: 'h', answerId: 'answer-1' }])

  const asset: MediaAsset = {
    id: newId('media'),
    blobId: newId('media'),
    blobKey: new Uint8Array([1]),
    blobHash: new Uint8Array([2]),
    mime: 'image/webp',
    byteLength: 3,
    width: 640,
    height: 640,
    people: { [personId]: {} },
  }
  const accepted = [...view!.suggestion.changes.keys()].filter(
    (index) => view!.suggestion.changes[index]!.op === 'addPerson',
  )
  const portraits = new Map([[personId, asset]])
  expect(await app.answerSuggestion(view!, accepted, 'Added.', new Map(), portraits)).toBe('done')
  expect(portraitOf(other.device.state(), personId)?.id).toBe(asset.id)

  await sync(server, other.device)
  expect((await (await openApp()).collectAnswers()).waiting).toEqual([])
  expect(dropBox.answers).toEqual([])
}, 30_000)

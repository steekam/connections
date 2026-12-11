import { env } from 'cloudflare:workers'
import {
  createExecutionContext,
  createScheduledController,
  waitOnExecutionContext,
} from 'cloudflare:test'
import type { Session } from '@tawi/api-contract'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import worker from '../../src/index'
import { addMember, appFor, authHeaders, json, newId, seedAccount, seedTree, url } from './helpers'

const DAY = 24 * 60 * 60 * 1000

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
})
afterEach(() => {
  vi.useRealTimers()
})

const daysPass = (days: number) => vi.setSystemTime(Date.now() + days * DAY)

const dailyJob = async (workerEnv: Cloudflare.Env = env) => {
  const ctx = createExecutionContext()
  worker.scheduled(createScheduledController({ cron: '0 7 * * *' }), workerEnv, ctx)
  await waitOnExecutionContext(ctx)
}

const family = async () => {
  const owner = await seedAccount()
  return { owner, treeId: await seedTree(owner) }
}

const upload = async (who: Session, treeId: string): Promise<string> => {
  const blobId = newId()
  const res = await appFor(who).fetch(
    new Request(url(`/api/trees/${treeId}/blobs/${blobId}`), {
      method: 'PUT',
      headers: {
        ...authHeaders,
        'Content-Type': 'application/octet-stream',
        'Content-Length': '512',
      },
      body: crypto.getRandomValues(new Uint8Array(512)),
    }),
  )
  expect(res.status).toBe(201)
  return blobId
}

const get = (who: Session, path: string) =>
  appFor(who).fetch(new Request(url(path), { headers: authHeaders }))

const opens = async (who: Session, treeId: string, blobId: string) => {
  const res = await get(who, `/api/trees/${treeId}/blobs/${blobId}`)
  await res.arrayBuffer()
  return res.status === 200
}

const list = async (who: Session, treeId: string) => {
  const res = await get(who, `/api/trees/${treeId}/blobs`)
  expect(res.status).toBe(200)
  return Object.fromEntries(
    (await res.json<{ id: string; unused: boolean }[]>()).map((b) => [b.id, b.unused]),
  )
}

const mark = async (who: Session, treeId: string, marks: { unused?: string[]; inUse?: string[] }) =>
  (
    await appFor(who).fetch(
      new Request(
        url(`/api/trees/${treeId}/blobs/marks`),
        json({ unused: [], inUse: [], ...marks }),
      ),
    )
  ).status

const stored = async (treeId: string, blobId: string) =>
  (await env.BLOBS.head(`blob/${treeId}/${blobId}`)) !== null

test('an unused photo opens for 30 days, then the daily job deletes it and only it', async () => {
  const { owner, treeId } = await family()
  const viewer = await seedAccount()
  await addMember(treeId, viewer, 'viewer')
  const [gone, kept] = [await upload(owner, treeId), await upload(owner, treeId)]
  daysPass(2)
  expect(await mark(owner, treeId, { unused: [gone] })).toBe(204)
  expect(await list(viewer, treeId)).toEqual({ [gone]: true, [kept]: false })

  daysPass(29)
  // Marking it again does not start the 30 days again.
  await mark(owner, treeId, { unused: [gone] })
  await dailyJob()
  expect(await opens(viewer, treeId, gone)).toBe(true)

  daysPass(1)
  await dailyJob()
  expect(await stored(treeId, gone)).toBe(false)
  expect(await list(viewer, treeId)).toEqual({ [kept]: false })
  expect(await opens(viewer, treeId, kept)).toBe(true)
  // Its space in the family's 100 MB is free again.
  const row = await env.DB.prepare('SELECT SUM(padded_bytes) AS used FROM blobs WHERE tree_id = ?')
    .bind(treeId)
    .first()
  expect(row).toEqual({ used: 512 })
})

test('a photo back in use is never deleted, however late it came back', async () => {
  const { owner, treeId } = await family()
  const editor = await seedAccount()
  await addMember(treeId, editor, 'editor')
  const blobId = await upload(owner, treeId)
  daysPass(2)
  await mark(owner, treeId, { unused: [blobId] })
  daysPass(30)
  expect(await mark(editor, treeId, { inUse: [blobId] })).toBe(204)
  await dailyJob()
  daysPass(365)
  await dailyJob()
  expect(await opens(owner, treeId, blobId)).toBe(true)

  // Removed again, it has 30 whole days more.
  await mark(owner, treeId, { unused: [blobId] })
  daysPass(29)
  await dailyJob()
  expect(await opens(owner, treeId, blobId)).toBe(true)
})

test('a phone cannot mark a photo added in the last day: the family may not have heard of it', async () => {
  const { owner, treeId } = await family()
  const blobId = await upload(owner, treeId)
  await mark(owner, treeId, { unused: [blobId] })
  expect(await list(owner, treeId)).toEqual({ [blobId]: false })
})

test('a photo named both ways is kept', async () => {
  const { owner, treeId } = await family()
  const blobId = await upload(owner, treeId)
  daysPass(2)
  await mark(owner, treeId, { unused: [blobId], inUse: [blobId] })
  expect(await list(owner, treeId)).toEqual({ [blobId]: false })
})

test('a purge that R2 interrupts finishes the next day', async () => {
  const { owner, treeId } = await family()
  const blobId = await upload(owner, treeId)
  daysPass(2)
  await mark(owner, treeId, { unused: [blobId] })
  daysPass(31)
  const BLOBS = new Proxy(env.BLOBS, {
    get: (bucket, key) => {
      if (key === 'delete') return () => Promise.reject(new Error('R2 is down'))
      return (Reflect.get(bucket, key) as () => unknown).bind(bucket)
    },
  })
  await dailyJob({ ...env, BLOBS }).catch(() => {})
  // It cannot come back half way: the file may be gone already.
  await mark(owner, treeId, { inUse: [blobId] })
  expect(await opens(owner, treeId, blobId)).toBe(false)
  expect(await list(owner, treeId)).toEqual({})

  daysPass(1)
  await dailyJob()
  expect(await stored(treeId, blobId)).toBe(false)
})

test('only editors mark, and only their own family’s photos', async () => {
  const { owner, treeId } = await family()
  const viewer = await seedAccount()
  const stranger = await family()
  await addMember(treeId, viewer, 'viewer')
  const blobId = await upload(owner, treeId)
  daysPass(2)
  expect(await mark(viewer, treeId, { unused: [blobId] })).toBe(403)
  expect(await mark(stranger.owner, treeId, { unused: [blobId] })).toBe(404)
  expect((await get(stranger.owner, `/api/trees/${treeId}/blobs`)).status).toBe(404)
  expect(await mark(stranger.owner, stranger.treeId, { unused: [blobId] })).toBe(204)
  expect(await list(owner, treeId)).toEqual({ [blobId]: false })
})

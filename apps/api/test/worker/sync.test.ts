import { exports } from 'cloudflare:workers'
import { expect, test } from 'vitest'
import { appFor, newId, seedAccount, seedTree, url } from './helpers'

const upgrade = { Upgrade: 'websocket' }

test('a malformed tree id is a 400 problem', async () => {
  const res = await exports.default.fetch(url('/sync/nope'), { headers: upgrade })
  expect(res.status).toBe(400)
})

test('a plain GET is told to upgrade', async () => {
  const res = await exports.default.fetch(url(`/sync/${newId()}`))
  expect(res.status).toBe(426)
})

test('the default app rejects every socket', async () => {
  const res = await exports.default.fetch(url(`/sync/${newId()}`), { headers: upgrade })
  expect(res.status).toBe(401)
})

test('a member reaches the TreeSync Durable Object stub', async () => {
  const owner = await seedAccount()
  const treeId = await seedTree(owner)
  const res = await appFor(owner).fetch(new Request(url(`/sync/${treeId}`), { headers: upgrade }))
  expect(res.status).toBe(501)
  expect(await res.json()).toMatchObject({ type: 'urn:tawi:problem:not-implemented' })
})

test('a non-member gets 404 and never reaches the Durable Object', async () => {
  const owner = await seedAccount()
  const treeId = await seedTree(owner)
  const res = await appFor(await seedAccount()).fetch(
    new Request(url(`/sync/${treeId}`), { headers: upgrade }),
  )
  expect(res.status).toBe(404)
})

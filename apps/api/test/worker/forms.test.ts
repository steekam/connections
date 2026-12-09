// The drop box behind "Ask for their side": a keeper makes a link, anyone holding it leaves a
// sealed answer, and only that keeper collects it.
import type { Session, TreeRole } from '@tawi/api-contract'
import { env } from 'cloudflare:workers'
import { describe, expect, test } from 'vitest'
import {
  addMember,
  appFor,
  authHeaders,
  b64url,
  json,
  newId,
  seedAccount,
  seedTree,
  url,
} from './helpers'

const DAY = 24 * 60 * 60 * 1000

const unlimited: RateLimit = { limit: async () => ({ success: true }) }
const app = (session: Session) => appFor(session, { AUTH_LIMIT: unlimited })

const newToken = () => crypto.getRandomValues(new Uint8Array(32))
const sealed = (fill: number) => b64url(new Uint8Array(560).fill(fill))

const createLink = async (keeper: Session, treeId: string, token = newToken()) => {
  const id = newId()
  const tokenHash = new Uint8Array(await crypto.subtle.digest('SHA-256', token))
  const response = await app(keeper).fetch(
    new Request(url('/api/forms'), json({ id, treeId, tokenHash: b64url(tokenHash) })),
  )
  return { id, token, response }
}

/** The relative has no account, so the request carries no session. */
const submit = async (token: Uint8Array, answer: string) => {
  const stranger = await seedAccount()
  return app(stranger).fetch(
    new Request(url('/api/forms/answers'), json({ token: b64url(token), sealed: answer })),
  )
}

const collect = async (session: Session) => {
  const response = await app(session).fetch(
    new Request(url('/api/forms/answers'), { headers: authHeaders }),
  )
  expect(response.status).toBe(200)
  return (await response.json()) as { linkId: string; sealed: string }[]
}

const family = async () => {
  const keeper = await seedAccount()
  return { keeper, treeId: await seedTree(keeper) }
}

const member = async (treeId: string, role: TreeRole) => {
  const session = await seedAccount()
  await addMember(treeId, session, role)
  return session
}

describe('the drop box', () => {
  test('an answer sent to a link is collected by the keeper who made it and nobody else', async () => {
    const { keeper, treeId } = await family()
    const { id, token, response } = await createLink(keeper, treeId)
    expect(response.status).toBe(201)

    expect((await submit(token, sealed(7))).status).toBe(204)

    expect(await collect(keeper)).toMatchObject([{ linkId: id, sealed: sealed(7) }])
    expect(await collect(await member(treeId, 'owner'))).toEqual([])
    expect(await collect(await member(treeId, 'viewer'))).toEqual([])
    expect(await collect((await family()).keeper)).toEqual([])
  })

  test('a link lasts 14 days', async () => {
    const { keeper, treeId } = await family()
    const before = Date.now()
    const { response } = await createLink(keeper, treeId)
    const { expiresAt } = (await response.json()) as { expiresAt: number }
    expect(expiresAt - before).toBeGreaterThanOrEqual(14 * DAY)
    expect(expiresAt - before).toBeLessThan(14 * DAY + 60_000)
  })

  test('an unknown and an expired link get the same answer, and nothing is kept', async () => {
    const { keeper, treeId } = await family()
    const { id, token } = await createLink(keeper, treeId)
    await env.DB.prepare('UPDATE form_links SET expires_at = ? WHERE id = ?')
      .bind(Date.now() - 1, id)
      .run()

    const expired = await submit(token, sealed(1))
    const unknown = await submit(newToken(), sealed(1))

    expect([expired.status, unknown.status]).toEqual([404, 404])
    expect(await expired.text()).toBe(await unknown.text())
    expect(await collect(keeper)).toEqual([])
  })

  test('a link takes 5 answers and refuses the sixth', async () => {
    const { keeper, treeId } = await family()
    const { token } = await createLink(keeper, treeId)
    const statuses: number[] = []
    for (let fill = 1; fill <= 6; fill++) statuses.push((await submit(token, sealed(fill))).status)
    expect(statuses).toEqual([204, 204, 204, 204, 204, 409])
    expect((await collect(keeper)).map((answer) => answer.sealed)).not.toContain(sealed(6))
  })

  test('an editor may make a link; a viewer and a stranger may not', async () => {
    const { treeId } = await family()
    const editor = await member(treeId, 'editor')
    const viewer = await member(treeId, 'viewer')
    expect((await createLink(editor, treeId)).response.status).toBe(201)
    expect((await createLink(viewer, treeId)).response.status).toBe(403)
    expect((await createLink(await seedAccount(), treeId)).response.status).toBe(404)
  })

  test('someone no longer allowed to change the family collects nothing', async () => {
    const { treeId } = await family()
    const editor = await member(treeId, 'editor')
    const { token } = await createLink(editor, treeId)
    await submit(token, sealed(2))
    expect(await collect(editor)).toHaveLength(1)

    await env.DB.prepare(
      "UPDATE tree_members SET role = 'viewer' WHERE tree_id = ? AND account_id = ?",
    )
      .bind(treeId, editor.accountId)
      .run()

    expect(await collect(editor)).toEqual([])
  })

  test('a body is counted as it is read, whatever length it claims', async () => {
    const { keeper, treeId } = await family()
    const { token } = await createLink(keeper, treeId)
    const body = new TextEncoder().encode(
      JSON.stringify({ token: b64url(token), sealed: sealed(3), more: 'x'.repeat(200_000) }),
    )
    const response = await app(keeper).fetch(
      new Request(url('/api/forms/answers'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': '100', ...authHeaders },
        body: new ReadableStream({
          start: (controller) => {
            controller.enqueue(body)
            controller.close()
          },
        }),
      }),
    )
    expect(response.status).toBe(413)
    expect(await collect(keeper)).toEqual([])
  })

  test('a body that is not an answer is refused', async () => {
    const { keeper } = await family()
    const post = (body: string) =>
      app(keeper).fetch(new Request(url('/api/forms/answers'), { ...json({}), body }))
    expect((await post('not json')).status).toBe(400)
    expect((await post('{"sealed":"AQID"}')).status).toBe(400)
  })
})

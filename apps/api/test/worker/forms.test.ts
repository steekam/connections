// The drop box behind "Ask for their side": a keeper makes a link, anyone holding it leaves a
// sealed answer, and only that keeper collects it.
import { maxBlobBytes, padme, type Session, type TreeRole } from '@tawi/api-contract'
import {
  createExecutionContext,
  createScheduledController,
  waitOnExecutionContext,
} from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterEach, describe, expect, test, vi } from 'vitest'
import worker from '../../src/index'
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
import { random } from './soft-client'
import { commitments, join, newTree, user, wraps, type Tree, type User } from './tree-client'

const DAY = 24 * 60 * 60 * 1000

const unlimited: RateLimit = { limit: async () => ({ success: true }) }
const app = (session: Session) => appFor(session, { AUTH_LIMIT: unlimited })

const newToken = () => crypto.getRandomValues(new Uint8Array(32))
const sealed = (fill: number) => b64url(new Uint8Array(560).fill(fill))

/** The link's record as the keeper's phone sealed it: bytes the server cannot read. */
const linkRecord = (fill: number) => b64url(new Uint8Array(120).fill(fill))

const createLink = async (
  keeper: Session,
  treeId: string,
  token = newToken(),
  record = linkRecord(9),
) => {
  const id = newId()
  const tokenHash = new Uint8Array(await crypto.subtle.digest('SHA-256', token))
  const response = await app(keeper).fetch(
    new Request(url('/api/forms'), json({ id, treeId, tokenHash: b64url(tokenHash), record })),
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

const check = async (token: Uint8Array) => {
  const stranger = await seedAccount()
  return app(stranger).fetch(new Request(url('/api/forms/check'), json({ token: b64url(token) })))
}

const deleteAnswer = (session: Session, answerId: string) =>
  app(session).fetch(
    new Request(url(`/api/forms/answers/${answerId}`), { method: 'DELETE', headers: authHeaders }),
  )

const cancel = (session: Session, id: string) =>
  app(session).fetch(
    new Request(url(`/api/forms/${id}`), { method: 'DELETE', headers: authHeaders }),
  )

/** A submit from one network address, against the real rate limits. */
const submitFrom = async (address: string, token: Uint8Array) =>
  appFor(await seedAccount()).fetch(
    new Request(
      url('/api/forms/answers'),
      json({ token: b64url(token), sealed: sealed(1) }, { 'cf-connecting-ip': address }),
    ),
  )

const runCron = async () => {
  const ctx = createExecutionContext()
  worker.scheduled(createScheduledController({ cron: '*/30 * * * *' }), env, ctx)
  await waitOnExecutionContext(ctx)
}

const collect = async (session: Session) => {
  const response = await app(session).fetch(
    new Request(url('/api/forms/answers'), { headers: authHeaders }),
  )
  expect(response.status).toBe(200)
  return (await response.json()) as {
    id: string
    linkId: string
    sealed: string
    record: string | null
  }[]
}

afterEach(() => {
  vi.useRealTimers()
})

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

  test('an unknown, a cancelled and an expired link are refused identically', async () => {
    const { keeper, treeId } = await family()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-03-01T12:00:00Z'))
    const expiredToken = new Uint8Array(32).fill(0x11)
    await createLink(keeper, treeId, expiredToken)
    vi.setSystemTime(new Date('2026-03-20T12:00:00Z'))
    const cancelledToken = new Uint8Array(32).fill(0x22)
    const { id } = await createLink(keeper, treeId, cancelledToken)
    expect((await cancel(keeper, id)).status).toBe(204)

    const refusals = []
    for (const token of [new Uint8Array(32).fill(0x33), cancelledToken, expiredToken]) {
      const response = await submit(token, sealed(1))
      refusals.push({
        status: response.status,
        headers: Object.fromEntries(response.headers),
        body: await response.text(),
      })
    }

    expect(refusals[0]?.status).toBe(404)
    expect(refusals[1]).toEqual(refusals[0])
    expect(refusals[2]).toEqual(refusals[0])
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

describe('asking what is waiting', () => {
  const waiting = async (session: Session) => {
    const response = await app(session).fetch(
      new Request(url('/api/forms/answers/waiting'), { headers: authHeaders }),
    )
    expect(response.status).toBe(200)
    return (await response.json()) as string[]
  }

  test('gives the keeper the id of each answer they can collect, and nothing else', async () => {
    const { keeper, treeId } = await family()
    const { token } = await createLink(keeper, treeId)
    expect(await waiting(keeper)).toEqual([])
    await submit(token, sealed(1))
    await submit(token, sealed(2))

    const ids = (await collect(keeper)).map((answer) => answer.id)
    expect(ids).toHaveLength(2)
    expect((await waiting(keeper)).sort()).toEqual(ids.sort())
    expect(await waiting(await member(treeId, 'owner'))).toEqual([])

    await deleteAnswer(keeper, ids[0]!)
    expect(await waiting(keeper)).toEqual([ids[1]])
  })

  test('tells someone no longer allowed to change the family nothing', async () => {
    const { treeId } = await family()
    const editor = await member(treeId, 'editor')
    const { token } = await createLink(editor, treeId)
    await submit(token, sealed(2))
    expect(await waiting(editor)).toHaveLength(1)

    await env.DB.prepare(
      "UPDATE tree_members SET role = 'viewer' WHERE tree_id = ? AND account_id = ?",
    )
      .bind(treeId, editor.accountId)
      .run()

    expect(await waiting(editor)).toEqual([])
  })
})

describe('checking a link before typing', () => {
  test('a live link passes until it is 14 days old, then looks like an unknown one', async () => {
    const { keeper, treeId } = await family()
    vi.useFakeTimers({ toFake: ['Date'] })
    const made = Date.parse('2026-03-01T12:00:00Z')
    vi.setSystemTime(made)
    const { token } = await createLink(keeper, treeId)
    expect((await check(token)).status).toBe(204)

    vi.setSystemTime(made + 14 * DAY + 1)
    const seen = async (response: Response) => ({
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: await response.text(),
    })
    const expired = await seen(await check(token))
    expect(expired.status).toBe(404)
    expect(await seen(await check(newToken()))).toEqual(expired)
  })

  test('a cancelled link is not found', async () => {
    const { keeper, treeId } = await family()
    const { id, token } = await createLink(keeper, treeId)
    await cancel(keeper, id)
    expect((await check(token)).status).toBe(404)
  })

  test('a link with five answers waiting is full until one is deleted', async () => {
    const { keeper, treeId } = await family()
    const { token } = await createLink(keeper, treeId)
    for (let fill = 1; fill <= 4; fill++) await submit(token, sealed(fill))
    expect((await check(token)).status).toBe(204)
    await submit(token, sealed(5))
    expect((await check(token)).status).toBe(409)

    const [first] = await collect(keeper)
    await deleteAnswer(keeper, first!.id)
    expect((await check(token)).status).toBe(204)
  })

  test('checks count against the token’s limit', async () => {
    const token = new Uint8Array(32).fill(0x99)
    const statuses: number[] = []
    for (let host = 1; host <= 11; host++) {
      const response = await appFor(await seedAccount()).fetch(
        new Request(
          url('/api/forms/check'),
          json({ token: b64url(token) }, { 'cf-connecting-ip': `192.0.2.${host}` }),
        ),
      )
      statuses.push(response.status)
    }
    expect(statuses).toEqual([404, 404, 404, 404, 404, 404, 404, 404, 404, 404, 429])
  })
})

describe('a keeper’s other phone', () => {
  test('is given each answer with the record stored for its link', async () => {
    const { keeper, treeId } = await family()
    const first = await createLink(keeper, treeId, newToken(), linkRecord(0xa1))
    const second = await createLink(keeper, treeId, newToken(), linkRecord(0xb2))
    await submit(first.token, sealed(1))
    await submit(second.token, sealed(2))

    const got = (await collect(keeper)).map((answer) => [answer.sealed, answer.record])

    expect(got).toHaveLength(2)
    expect(got).toContainEqual([sealed(1), linkRecord(0xa1)])
    expect(got).toContainEqual([sealed(2), linkRecord(0xb2)])
  })
})

describe('deleting a collected answer', () => {
  test('removes that answer only, and the link still takes more', async () => {
    const { keeper, treeId } = await family()
    const { token } = await createLink(keeper, treeId)
    await submit(token, sealed(1))
    await submit(token, sealed(2))
    const first = (await collect(keeper)).find((answer) => answer.sealed === sealed(1))!

    expect((await deleteAnswer(keeper, first.id)).status).toBe(204)

    expect((await collect(keeper)).map((answer) => answer.sealed)).toEqual([sealed(2)])
    expect((await submit(token, sealed(3))).status).toBe(204)
  })

  test('is refused to anyone but the link’s keeper', async () => {
    const { keeper, treeId } = await family()
    const { token } = await createLink(keeper, treeId)
    await submit(token, sealed(4))
    const [answer] = await collect(keeper)

    for (const other of [
      await member(treeId, 'owner'),
      await member(treeId, 'editor'),
      await member(treeId, 'viewer'),
      (await family()).keeper,
    ]) {
      expect((await deleteAnswer(other, answer!.id)).status).toBe(404)
    }

    expect((await collect(keeper)).map((kept) => kept.sealed)).toEqual([sealed(4)])
  })
})

describe('cancelling a link', () => {
  test('deletes its answers and leaves the keeper’s other links alone', async () => {
    const { keeper, treeId } = await family()
    const dropped = await createLink(keeper, treeId)
    const kept = await createLink(keeper, treeId)
    await submit(dropped.token, sealed(4))
    await submit(kept.token, sealed(5))

    expect((await cancel(keeper, dropped.id)).status).toBe(204)

    expect((await collect(keeper)).map((answer) => answer.sealed)).toEqual([sealed(5)])
    expect((await submit(kept.token, sealed(6))).status).toBe(204)
  })

  test('is only for whoever made it', async () => {
    const { keeper, treeId } = await family()
    const { id, token } = await createLink(keeper, treeId)
    await submit(token, sealed(8))

    await cancel(await member(treeId, 'owner'), id)
    await cancel((await family()).keeper, id)

    expect(await collect(keeper)).toHaveLength(1)
    expect((await submit(token, sealed(9))).status).toBe(204)
  })
})

describe('a maker who may no longer change the family', () => {
  /** A removal or demotion, which both come with a new key. */
  const takeAway = async (owner: User, tree: Tree, maker: User, change: 'removed' | 'viewer') => {
    const first = await tree.entry(
      owner,
      change === 'removed'
        ? { type: 'member-removed', accountId: maker.accountId }
        : { type: 'role-changed', accountId: maker.accountId, role: 'viewer', details: false },
    )
    tree.entries.push(first)
    const rotated = await tree.entry(owner, {
      type: 'key-rotated',
      epoch: 2,
      ...commitments,
      cutoffs: [],
    })
    tree.entries.push(rotated)
    const { body: members } = await owner.phone.call('GET', `/api/trees/${tree.treeId}/members`)
    const response = await owner.phone.call('POST', `/api/trees/${tree.treeId}/epochs`, {
      seenSeq: 0,
      dropped: [],
      logEntries: [first, rotated].map(b64url),
      keyWraps: (members as { accountId: string; role: TreeRole }[])
        .filter((m) => change === 'viewer' || m.accountId !== maker.accountId)
        .flatMap((m) =>
          wraps(
            { accountId: m.accountId } as User,
            m.accountId !== maker.accountId && m.role !== 'viewer',
          ),
        ),
      sealedKeyrings: { main: b64url(random(80)), details: b64url(random(80)) },
    })
    expect(response.status).toBe(204)
  }

  const askingFamily = async () => {
    const owner = await user()
    const tree = await newTree(owner)
    await join(owner, tree, await user(), 'owner')
    const maker = await user()
    await join(owner, tree, maker, 'editor')
    const other = await user()
    await join(owner, tree, other, 'editor')
    const answered = await createLink(maker, tree.treeId)
    const unanswered = await createLink(maker, tree.treeId)
    await submit(answered.token, sealed(1))
    const others = await createLink(other, tree.treeId)
    await submit(others.token, sealed(2))
    return { owner, tree, maker, other, links: [answered, unanswered], others }
  }

  const expectClosed = async (links: { token: Uint8Array }[]) => {
    for (const { token } of links) expect((await check(token)).status).toBe(404)
  }

  const answersStored = async (linkId: string) =>
    (await env.DB.prepare('SELECT 1 FROM form_answers WHERE link_id = ?').bind(linkId).all())
      .results.length

  test('removed: their links and answers go, and coming back does not restore them', async () => {
    const { owner, tree, maker, other, links, others } = await askingFamily()

    await takeAway(owner, tree, maker, 'removed')

    await expectClosed(links)
    expect(await answersStored(links[0]!.id)).toBe(0)
    expect((await check(others.token)).status).toBe(204)
    expect((await collect(other)).map((answer) => answer.sealed)).toEqual([sealed(2)])

    await join(owner, tree, maker, 'editor', 2)

    await expectClosed(links)
    expect(await collect(maker)).toEqual([])
  })

  test('made a viewer: their links and answers go, and a promotion does not restore them', async () => {
    const { owner, tree, maker, other, links, others } = await askingFamily()

    await takeAway(owner, tree, maker, 'viewer')

    await expectClosed(links)
    expect(await answersStored(links[0]!.id)).toBe(0)
    expect((await check(others.token)).status).toBe(204)
    expect((await collect(other)).map((answer) => answer.sealed)).toEqual([sealed(2)])

    const promotion = await tree.entry(owner, {
      type: 'role-changed',
      accountId: maker.accountId,
      role: 'editor',
      details: true,
    })
    const promoted = await owner.phone.call('POST', `/api/trees/${tree.treeId}/membership-log`, {
      logEntry: b64url(promotion),
      keyWraps: wraps(maker),
    })
    expect(promoted.status).toBe(204)

    await expectClosed(links)
    expect(await collect(maker)).toEqual([])
  })
})

describe('expiry', () => {
  test('an answer waits 30 days for its keeper, even after its link has expired', async () => {
    const { keeper, treeId } = await family()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-03-01T12:00:00Z'))
    const early = await createLink(keeper, treeId, new Uint8Array(32).fill(0x44))
    await submit(early.token, sealed(1))
    vi.setSystemTime(new Date('2026-03-10T12:00:00Z'))
    const late = await createLink(keeper, treeId, new Uint8Array(32).fill(0x55))
    await submit(late.token, sealed(2))

    // The first link ran out on 15 March; the second runs until 24 March.
    vi.setSystemTime(new Date('2026-03-16T12:00:00Z'))
    expect((await collect(keeper)).map((answer) => answer.sealed)).toEqual([sealed(1), sealed(2)])

    await runCron()

    expect((await collect(keeper)).map((answer) => answer.sealed)).toEqual([sealed(1), sealed(2)])
    expect((await submit(early.token, sealed(3))).status).toBe(404)

    // The first answer is now 32 days old, the second 23.
    vi.setSystemTime(new Date('2026-04-02T12:00:00Z'))
    await runCron()

    expect((await collect(keeper)).map((answer) => answer.sealed)).toEqual([sealed(2)])
  })
})

describe('guessing is throttled', () => {
  /** Tries can straddle two one-minute windows, so the limit bites at try 11 to 20. */
  const expectRefusedAfterTen = (statuses: number[]) => {
    const first = statuses.indexOf(429)
    expect(first).toBeGreaterThanOrEqual(10)
    expect(statuses.slice(0, first).every((status) => status === 404)).toBe(true)
    expect(statuses.slice(first).every((status) => status === 429)).toBe(true)
  }

  test('one link’s token is refused after 10 tries a minute, from however many addresses', async () => {
    const token = new Uint8Array(32).fill(0x66)
    const statuses: number[] = []
    for (let host = 1; host <= 21; host++) {
      statuses.push((await submitFrom(`198.51.100.${host}`, token)).status)
    }
    expectRefusedAfterTen(statuses)
    expect((await submitFrom('198.51.100.99', new Uint8Array(32).fill(0x77))).status).toBe(404)
  })

  test('one address is refused after 10 tries a minute, whatever tokens it guesses', async () => {
    const statuses: number[] = []
    for (let guess = 0x81; guess < 0x81 + 21; guess++) {
      statuses.push((await submitFrom('203.0.113.9', new Uint8Array(32).fill(guess))).status)
    }
    expectRefusedAfterTen(statuses)
  })
})

describe('photos with an answer', () => {
  const picture = (fill: number, length = padme(5_000)) => new Uint8Array(length).fill(fill)

  const sendPhoto = async (token: Uint8Array, body: Uint8Array, length = body.length) =>
    app(await seedAccount()).fetch(
      new Request(url('/api/forms/photos'), {
        method: 'POST',
        headers: {
          ...authHeaders,
          'Content-Type': 'application/octet-stream',
          'Content-Length': String(length),
          'x-tawi-form-token': b64url(token),
        },
        body,
      }),
    )
  const sent = async (token: Uint8Array, body: Uint8Array) => {
    const response = await sendPhoto(token, body)
    expect(response.status).toBe(201)
    return ((await response.json()) as { id: string }).id
  }
  const submitWith = async (token: Uint8Array, photos: string[]) =>
    app(await seedAccount()).fetch(
      new Request(
        url('/api/forms/answers'),
        json({ token: b64url(token), sealed: sealed(1), photos }),
      ),
    )
  const fetchPhoto = (session: Session, answerId: string, photoId: string) =>
    app(session).fetch(
      new Request(url(`/api/forms/answers/${answerId}/photos/${photoId}`), {
        headers: authHeaders,
      }),
    )
  const files = async (linkId: string) =>
    (await env.BLOBS.list({ prefix: `form/${linkId}/` })).objects.length
  const rows = async (linkId: string) =>
    (await env.DB.prepare('SELECT COUNT(*) AS n FROM form_photos WHERE link_id = ?')
      .bind(linkId)
      .first<{ n: number }>())!.n

  /** A link with one answer and its photo. */
  const answered = async () => {
    const { keeper, treeId } = await family()
    const { id, token } = await createLink(keeper, treeId)
    const photoId = await sent(token, picture(7))
    expect((await submitWith(token, [photoId])).status).toBe(204)
    const [answer] = await collect(keeper)
    return { keeper, treeId, linkId: id, token, photoId, answerId: answer!.id }
  }

  test('the keeper gets the photo, and nobody else does', async () => {
    const { keeper, treeId, photoId, answerId } = await answered()
    const response = await fetchPhoto(keeper, answerId, photoId)
    expect(response.status).toBe(200)
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(picture(7))

    for (const other of [await member(treeId, 'owner'), await member(treeId, 'viewer')]) {
      expect((await fetchPhoto(other, answerId, photoId)).status).toBe(404)
    }
    await env.DB.prepare("UPDATE tree_members SET role = 'viewer' WHERE account_id = ?")
      .bind(keeper.accountId)
      .run()
    expect((await fetchPhoto(keeper, answerId, photoId)).status).toBe(404)
  })

  test('an unknown and a cancelled link take no photo, and nothing is stored', async () => {
    const { keeper, treeId } = await family()
    const { id, token } = await createLink(keeper, treeId)
    await cancel(keeper, id)
    expect((await sendPhoto(token, picture(1))).status).toBe(404)
    expect((await sendPhoto(newToken(), picture(1))).status).toBe(404)
    expect(await files(id)).toBe(0)
  })

  test('a file too large, of a telling size, or longer than it claims is refused', async () => {
    const { keeper, treeId } = await family()
    const { id, token } = await createLink(keeper, treeId)
    const tooLarge = padme(maxBlobBytes + 1)
    expect((await sendPhoto(token, picture(1, tooLarge))).status).toBe(413)
    expect((await sendPhoto(token, picture(1, 5_001))).status).toBe(400)
    expect((await sendPhoto(token, picture(1), padme(1_000))).status).toBe(400)
    expect(await files(id)).toBe(0)
    expect(await rows(id)).toBe(0)
  })

  test('a link holds at most 15 photos, however many are sent at once', async () => {
    const { keeper, treeId } = await family()
    const { id, token } = await createLink(keeper, treeId)
    const responses = await Promise.all(
      Array.from({ length: 20 }, (_, fill) => sendPhoto(token, picture(fill))),
    )
    const statuses = responses.map((response) => response.status)
    expect(statuses.filter((status) => status === 201)).toHaveLength(15)
    expect(statuses.filter((status) => status === 409)).toHaveLength(5)
    expect(await files(id)).toBe(15)
  })

  test('a keeper’s links hold at most 60 photos together', async () => {
    const { keeper, treeId } = await family()
    const links = await Promise.all(Array.from({ length: 5 }, () => createLink(keeper, treeId)))
    await env.DB.batch(
      links
        .slice(0, 4)
        .flatMap(({ id }) =>
          Array.from({ length: 15 }, () =>
            env.DB.prepare(
              'INSERT INTO form_photos (id, link_id, created_at) VALUES (?, ?, ?)',
            ).bind(newId(), id, Date.now()),
          ),
        ),
    )
    expect((await sendPhoto(links[4]!.token, picture(1))).status).toBe(409)
    const other = await family()
    const elsewhere = await createLink(other.keeper, other.treeId)
    expect((await sendPhoto(elsewhere.token, picture(1))).status).toBe(201)
  })

  test('sending photos counts against the token’s limit', async () => {
    const token = newToken()
    const statuses: number[] = []
    for (let host = 1; host <= 11; host++) {
      const response = await appFor(await seedAccount()).fetch(
        new Request(url('/api/forms/photos'), {
          method: 'POST',
          headers: {
            ...authHeaders,
            'Content-Type': 'application/octet-stream',
            'Content-Length': '1',
            'cf-connecting-ip': `198.51.100.${host}`,
            'x-tawi-form-token': b64url(token),
          },
          body: picture(1, 1),
        }),
      )
      statuses.push(response.status)
    }
    expect(statuses).toEqual([...Array.from({ length: 10 }, () => 404), 429])
  })

  test('an answer can claim only its own link’s photos, once, and no more than three', async () => {
    const { keeper, treeId } = await family()
    const mine = await createLink(keeper, treeId)
    const other = await createLink(keeper, treeId)
    const photo = await sent(other.token, picture(1))
    expect((await submitWith(mine.token, [photo])).status).toBe(400)
    expect((await submitWith(mine.token, ['made-up'])).status).toBe(400)
    expect((await submitWith(other.token, [photo, photo])).status).toBe(400)
    expect((await submitWith(other.token, ['a', 'b', 'c', 'd'])).status).toBe(400)
    expect(await collect(keeper)).toEqual([])
    expect((await submitWith(other.token, [photo])).status).toBe(204)
    expect((await submitWith(other.token, [photo])).status).toBe(400)
    expect(await collect(keeper)).toHaveLength(1)
  })

  test('go with their answer', async () => {
    const { keeper, linkId, token, answerId } = await answered()
    const kept = await sent(token, picture(8))
    await deleteAnswer(keeper, answerId)
    expect(await files(linkId)).toBe(1)
    expect((await submitWith(token, [kept])).status).toBe(204)
  })

  test('go with their link when it is cancelled, claimed or not', async () => {
    const { keeper, linkId, token } = await answered()
    await sent(token, picture(8))
    expect(await files(linkId)).toBe(2)
    await cancel(keeper, linkId)
    expect(await files(linkId)).toBe(0)
    expect(await rows(linkId)).toBe(0)
  })

  test('go when the maker is taken out of the family, once the cron runs', async () => {
    const { linkId } = await answered()
    await env.DB.prepare('DELETE FROM form_links WHERE id = ?').bind(linkId).run()
    await runCron()
    expect(await files(linkId)).toBe(0)
  })

  test('that no answer claims go within hours, and the rest with the answer or the link', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const start = Date.parse('2026-03-01T12:00:00Z')
    vi.setSystemTime(start)
    const { linkId, token } = await answered()
    const unclaimed = await sent(token, picture(8))
    vi.setSystemTime(start + DAY / 24 + 1)
    expect((await submitWith(token, [unclaimed])).status).toBe(400)
    vi.setSystemTime(start + DAY / 12)
    await runCron()
    expect(await files(linkId)).toBe(1)

    // Sent in the link's last minute: it goes with the link, not two hours later.
    vi.setSystemTime(start + 14 * DAY - 60_000)
    await sent(token, picture(9))
    vi.setSystemTime(start + 14 * DAY)
    await runCron()
    expect(await files(linkId)).toBe(1)

    vi.setSystemTime(start + 30 * DAY)
    await runCron()
    expect(await files(linkId)).toBe(0)
    expect(await rows(linkId)).toBe(0)
  })
})

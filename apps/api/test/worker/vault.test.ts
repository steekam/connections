// The account vault: one sealed record per account, written with compare and set.
import { describe, expect, test } from 'vitest'
import { appFor, authHeaders, b64url, seedAccount, url } from './helpers'

const sealed = (fill: number, length = 512) => new Uint8Array(length).fill(fill)

const put = (expectedVersion: number, fill: number, bytes = sealed(fill)) =>
  new Request(url('/api/vault'), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...authHeaders },
    body: JSON.stringify({ expectedVersion, sealed: b64url(bytes) }),
  })

const get = () => new Request(url('/api/vault'), { headers: authHeaders })

const versionOf = async (response: Response) =>
  ((await response.json()) as { version: number }).version

describe('account vault', () => {
  test('answers null until something is written, then returns what was written', async () => {
    const app = appFor(await seedAccount())
    const empty = await app.fetch(get())
    expect([empty.status, await empty.json()]).toEqual([200, null])
    const first = await app.fetch(put(0, 1))
    expect(first.status).toBe(200)
    expect(await first.json()).toEqual({ version: 1 })
    expect(await (await app.fetch(get())).json()).toEqual({ version: 1, sealed: b64url(sealed(1)) })
  })

  test('a write names the version it replaces: a stale one is refused and changes nothing', async () => {
    const app = appFor(await seedAccount())
    await app.fetch(put(0, 1))
    expect(await (await app.fetch(put(1, 2))).json()).toEqual({ version: 2 })
    // A phone that read version 1 and writes late, and one that thinks nothing exists yet.
    expect((await app.fetch(put(1, 3))).status).toBe(409)
    expect((await app.fetch(put(0, 4))).status).toBe(409)
    expect(await versionOf(await app.fetch(get()))).toBe(2)
  })

  test('one account never reads or replaces another account’s vault', async () => {
    const mine = appFor(await seedAccount())
    const other = appFor(await seedAccount())
    await mine.fetch(put(0, 1))
    expect(await (await other.fetch(get())).json()).toBeNull()
    expect((await other.fetch(put(1, 9))).status).toBe(409)
    expect(await versionOf(await mine.fetch(get()))).toBe(1)
  })

  test('refuses an empty record and one over the size limit', async () => {
    const app = appFor(await seedAccount())
    expect((await app.fetch(put(0, 1, sealed(0, 0)))).status).toBe(400)
    expect((await app.fetch(put(0, 1, sealed(1, 70_000)))).status).toBe(400)
  })
})

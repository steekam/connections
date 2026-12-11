import { maxBlobBytes, maxFamilyBlobBytes, maxUploadsPerDay, padme } from '@tawi/api-contract'
import { env } from 'cloudflare:workers'
import { describe, expect, test, vi } from 'vitest'
import { makeApp } from '../../src/app'
import { addMember, appFor, authHeaders, newId, seedAccount, seedTree, url } from './helpers'

const put = (path: string, body: Uint8Array) =>
  new Request(url(path), {
    method: 'PUT',
    headers: {
      ...authHeaders,
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(body.length),
    },
    body,
  })

const randomBytes = (n: number) => {
  const out = new Uint8Array(n)
  for (let i = 0; i < n; i += 65536) crypto.getRandomValues(out.subarray(i, Math.min(n, i + 65536)))
  return out
}

describe('blob upload', () => {
  test('stores a padded blob in R2 and records its size in D1', async () => {
    const owner = await seedAccount()
    const treeId = await seedTree(owner)
    const blobId = newId()
    const bytes = randomBytes(padme(70_000))
    const res = await appFor(owner).fetch(put(`/api/trees/${treeId}/blobs/${blobId}`, bytes))
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ id: blobId, paddedBytes: bytes.length })

    const object = await env.BLOBS.get(`blob/${treeId}/${blobId}`)
    expect(new Uint8Array(await object!.arrayBuffer())).toEqual(bytes)
    const row = await env.DB.prepare(
      'SELECT tree_id, padded_bytes, uploaded_by FROM blobs WHERE id = ?',
    )
      .bind(blobId)
      .first()
    expect(row).toEqual({
      tree_id: treeId,
      padded_bytes: bytes.length,
      uploaded_by: owner.deviceId,
    })
  })

  test('downloads the same bytes for a viewer', async () => {
    const owner = await seedAccount()
    const viewer = await seedAccount()
    const treeId = await seedTree(owner)
    await addMember(treeId, viewer, 'viewer')
    const blobId = newId()
    const bytes = randomBytes(padme(5000))
    await appFor(owner).fetch(put(`/api/trees/${treeId}/blobs/${blobId}`, bytes))
    const res = await appFor(viewer).fetch(
      new Request(url(`/api/trees/${treeId}/blobs/${blobId}`), { headers: authHeaders }),
    )
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toBe('application/octet-stream')
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(bytes)
  })

  test('rejects a size that is not a Padmé size', async () => {
    const owner = await seedAccount()
    const treeId = await seedTree(owner)
    const res = await appFor(owner).fetch(
      put(`/api/trees/${treeId}/blobs/${newId()}`, randomBytes(1001)),
    )
    expect(res.status).toBe(400)
    expect((await res.json<{ errors: unknown }>()).errors).toEqual([
      { path: ['headers', 'content-length'] },
    ])
  })

  test('rejects a declared size over the cap before reading the body', async () => {
    const owner = await seedAccount()
    const treeId = await seedTree(owner)
    const { readable, writable } = new TransformStream()
    void writable.close()
    const res = await appFor(owner).fetch(
      new Request(url(`/api/trees/${treeId}/blobs/${newId()}`), {
        method: 'PUT',
        headers: { ...authHeaders, 'Content-Length': String(maxBlobBytes + 1) },
        body: readable,
      }),
    )
    expect(res.status).toBe(413)
  })

  test('refuses a 200 kB upload', async () => {
    const owner = await seedAccount()
    const treeId = await seedTree(owner)
    const res = await appFor(owner).fetch(
      put(`/api/trees/${treeId}/blobs/${newId()}`, randomBytes(padme(200_000))),
    )
    expect(res.status).toBe(413)
  })

  test('viewers cannot upload and strangers see 404', async () => {
    const owner = await seedAccount()
    const viewer = await seedAccount()
    const stranger = await seedAccount()
    const treeId = await seedTree(owner)
    await addMember(treeId, viewer, 'viewer')
    const path = `/api/trees/${treeId}/blobs/${newId()}`
    expect((await appFor(viewer).fetch(put(path, randomBytes(512)))).status).toBe(403)
    expect((await appFor(stranger).fetch(put(path, randomBytes(512)))).status).toBe(404)
  })

  test('rejects a body shorter than its declared size', async () => {
    const owner = await seedAccount()
    const treeId = await seedTree(owner)
    const blobId = newId()
    const res = await appFor(owner).fetch(
      new Request(url(`/api/trees/${treeId}/blobs/${blobId}`), {
        method: 'PUT',
        headers: { ...authHeaders, 'Content-Length': '1024' },
        body: new ReadableStream({
          start(controller) {
            controller.enqueue(randomBytes(100))
            controller.close()
          },
        }),
      }),
    )
    expect(res.status).toBe(400)
    expect(await env.BLOBS.head(`blob/${treeId}/${blobId}`)).toBeNull()
  })

  test('concurrent uploads of one id keep exactly one body', async () => {
    const owner = await seedAccount()
    const treeId = await seedTree(owner)
    const blobId = newId()
    const path = `/api/trees/${treeId}/blobs/${blobId}`
    const bodies = [randomBytes(512), randomBytes(512)]
    const app = appFor(owner)
    const statuses = (await Promise.all(bodies.map((body) => app.fetch(put(path, body))))).map(
      (r) => r.status,
    )
    expect([...statuses].sort()).toEqual([201, 409])
    const object = await env.BLOBS.get(`blob/${treeId}/${blobId}`)
    expect(new Uint8Array(await object!.arrayBuffer())).toEqual(bodies[statuses.indexOf(201)])
  })

  test('a blob id used in one tree cannot be reused in another', async () => {
    const owner = await seedAccount()
    const blobId = newId()
    const first = await seedTree(owner)
    const second = await seedTree(owner)
    const app = appFor(owner)
    expect(
      (await app.fetch(put(`/api/trees/${first}/blobs/${blobId}`, randomBytes(512)))).status,
    ).toBe(201)
    expect(
      (await app.fetch(put(`/api/trees/${second}/blobs/${blobId}`, randomBytes(512)))).status,
    ).toBe(409)
    expect(await env.BLOBS.head(`blob/${second}/${blobId}`)).toBeNull()
  })

  test('never overwrites an existing blob', async () => {
    const owner = await seedAccount()
    const treeId = await seedTree(owner)
    const path = `/api/trees/${treeId}/blobs/${newId()}`
    expect((await appFor(owner).fetch(put(path, randomBytes(512)))).status).toBe(201)
    expect((await appFor(owner).fetch(put(path, randomBytes(512)))).status).toBe(409)
  })
})

const get = (path: string, ip = '192.0.2.50') =>
  new Request(url(path), { headers: { ...authHeaders, 'cf-connecting-ip': ip } })

/** Stands in for `count` stored uploads, without storing any files. */
const seedUploads = (
  treeId: string,
  deviceId: string,
  { count = 1, bytes = 512, at = Date.now() }: { count?: number; bytes?: number; at?: number },
) =>
  env.DB.batch(
    Array.from({ length: count }, () =>
      env.DB.prepare(
        'INSERT INTO blobs (id, tree_id, padded_bytes, uploaded_by, created_at) VALUES (?, ?, ?, ?, ?)',
      ).bind(newId(), treeId, bytes, deviceId, at),
    ),
  )

const outcomes = async (responses: Response[]) =>
  (
    await Promise.all(
      responses.map(async (r) =>
        r.status === 201 ? 'stored' : (await r.json<{ type: string }>()).type,
      ),
    )
  ).sort()

describe('upload limits', () => {
  test('uploads sent at once cannot pass the family photo space, and stored photos still open', async () => {
    const owner = await seedAccount()
    const treeId = await seedTree(owner)
    const app = appFor(owner)
    const first = `/api/trees/${treeId}/blobs/${newId()}`
    expect((await app.fetch(put(first, randomBytes(512)))).status).toBe(201)
    // Room for exactly two more.
    await seedUploads(treeId, owner.deviceId, { bytes: maxFamilyBlobBytes - 3 * 512 })

    const responses = await Promise.all(
      Array.from({ length: 5 }, () =>
        app.fetch(put(`/api/trees/${treeId}/blobs/${newId()}`, randomBytes(512))),
      ),
    )
    const full = 'urn:tawi:problem:photo-space-full'
    expect(await outcomes(responses)).toEqual(['stored', 'stored', full, full, full])
    expect((await app.fetch(get(first))).status).toBe(200)

    const another = await seedTree(owner)
    const elsewhere = put(`/api/trees/${another}/blobs/${newId()}`, randomBytes(512))
    expect((await app.fetch(elsewhere)).status).toBe(201)
  })

  test("uploads sent at once cannot pass the account's daily limit, whichever family or phone", async () => {
    const owner = await seedAccount()
    const editor = await seedAccount()
    const otherPhone = newId()
    await env.DB.prepare(
      'INSERT INTO devices (id, account_id, sign_pk, created_at) VALUES (?, ?, ?, ?)',
    )
      .bind(otherPhone, owner.accountId, randomBytes(32), Date.now())
      .run()
    const treeId = await seedTree(owner)
    const another = await seedTree(owner)
    await addMember(treeId, editor, 'editor')
    await seedUploads(another, otherPhone, { count: maxUploadsPerDay - 1 })
    await seedUploads(treeId, owner.deviceId, { at: Date.now() - 25 * 60 * 60 * 1000 })

    const upload = (who: typeof owner) =>
      appFor(who).fetch(put(`/api/trees/${treeId}/blobs/${newId()}`, randomBytes(512)))
    const responses = await Promise.all([upload(owner), upload(owner), upload(owner)])
    const spent = 'urn:tawi:problem:too-many-uploads-today'
    expect(await outcomes(responses)).toEqual(['stored', spent, spent])
    expect((await upload(editor)).status).toBe(201)
  })
})

describe('an upload that fails part way', () => {
  test('can be sent again at once when the file was not stored', async () => {
    const owner = await seedAccount()
    const path = `/api/trees/${await seedTree(owner)}/blobs/${newId()}`
    const short = new Request(url(path), {
      method: 'PUT',
      headers: { ...authHeaders, 'Content-Length': '1024' },
      body: new Blob([randomBytes(100)]).stream(),
    })
    expect((await appFor(owner).fetch(short)).status).toBe(400)
    expect((await appFor(owner).fetch(put(path, randomBytes(1024)))).status).toBe(201)
  })

  test('leaves nothing behind for good when D1 goes down after the file is stored', async () => {
    const owner = await seedAccount()
    const treeId = await seedTree(owner)
    const blobId = newId()
    const path = `/api/trees/${treeId}/blobs/${blobId}`
    let down = false
    const DB = new Proxy(env.DB, {
      get: (db, key) => {
        if (down) throw new Error('D1 is down')
        const value = Reflect.get(db, key) as unknown
        return typeof value === 'function' ? value.bind(db) : value
      },
    })
    const BLOBS = new Proxy(env.BLOBS, {
      get: (bucket, key) => {
        if (key !== 'put') return (Reflect.get(bucket, key) as () => unknown).bind(bucket)
        return async (...args: Parameters<R2Bucket['put']>) => {
          const stored = await bucket.put(...args)
          down = true
          return stored
        }
      },
    })
    expect((await appFor(owner, { DB, BLOBS }).fetch(put(path, randomBytes(512)))).status).toBe(500)
    expect(down).toBe(true)
    expect((await appFor(owner).fetch(get(path))).status).toBe(404)

    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 16 * 60 * 1000 })
    try {
      const other = `/api/trees/${treeId}/blobs/${newId()}`
      expect((await appFor(owner).fetch(put(other, randomBytes(512)))).status).toBe(201)
      expect(await env.BLOBS.head(`blob/${treeId}/${blobId}`)).toBeNull()
      expect((await appFor(owner).fetch(put(path, randomBytes(512)))).status).toBe(201)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('photo download limits', () => {
  const refuse: RateLimit = { limit: async () => ({ success: false }) }

  test('relatives at one address can load more photos than the general limit allows', async () => {
    const owner = await seedAccount()
    const viewer = await seedAccount()
    const treeId = await seedTree(owner)
    await addMember(treeId, viewer, 'viewer')
    const path = `/api/trees/${treeId}/blobs/${newId()}`
    await appFor(owner).fetch(put(path, randomBytes(512)))
    const ip = '192.0.2.60'
    for (const app of [appFor(owner), appFor(viewer)])
      for (let i = 0; i < 160; i++) expect((await app.fetch(get(path, ip))).status).toBe(200)
    expect((await appFor(owner).fetch(get('/api/trees', ip))).status).toBe(200)
  })

  test('one account loading too many does not stop a relative at the same address', async () => {
    const owner = await seedAccount()
    const viewer = await seedAccount()
    const treeId = await seedTree(owner)
    await addMember(treeId, viewer, 'viewer')
    const path = `/api/trees/${treeId}/blobs/${newId()}`
    await appFor(owner).fetch(put(path, randomBytes(512)))
    const used = new Set<string>()
    const PHOTO_LIMIT: RateLimit = {
      limit: async ({ key }) => {
        const success = !used.has(key)
        used.add(key)
        return { success }
      },
    }
    const status = async (who: typeof owner) =>
      (await appFor(who, { PHOTO_LIMIT }).fetch(get(path))).status
    expect(await status(owner)).toBe(200)
    expect(await status(owner)).toBe(429)
    expect(await status(viewer)).toBe(200)
  })

  test('downloads without a session are still limited by address', async () => {
    const app = makeApp({ ...env, PHOTO_IP_LIMIT: refuse })
    const path = `/api/trees/${newId()}/blobs/${newId()}`
    expect((await app.fetch(get(path))).status).toBe(429)
  })
})

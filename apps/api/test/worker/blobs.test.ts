import { maxBlobBytes, padme } from '@tawi/api-contract'
import { env } from 'cloudflare:workers'
import { describe, expect, test } from 'vitest'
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

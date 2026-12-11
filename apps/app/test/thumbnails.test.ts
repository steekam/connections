import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { KEPT_OFF_SCREEN, WAIT_AFTER_REFUSAL, watchThumbnail } from '../src/photos/thumbnails'

type Request = { id: string; arrive: () => void; refuse: () => void }
let requests: Request[] = []

vi.mock('../src/photos/load', () => ({
  loadPhoto: ({ blobId }: { blobId: string }) =>
    new Promise((resolve, reject) => {
      requests.push({
        id: blobId,
        arrive: () => resolve(new Uint8Array([0xff, 0xd8, 0xff])),
        refuse: () => reject({ _tag: 'RateLimited' }),
      })
    }),
}))

const file = (blobId: string) => ({ blobId, blobKey: new Uint8Array(), blobHash: new Uint8Array() })
const asked = () => requests.map((request) => request.id)
const settle = () => vi.advanceTimersByTimeAsync(0)

describe('thumbnails', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    requests = []
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('fetches four at a time, and skips one that left the screen before its turn', async () => {
    const shown: string[] = []
    const stop = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) =>
      watchThumbnail(file(id), () => shown.push(id)),
    )
    await settle()
    expect(asked()).toEqual(['a', 'b', 'c', 'd'])

    stop[4]!()
    requests[0]!.arrive()
    await settle()
    expect(shown).toEqual(['a'])
    expect(asked()).toEqual(['a', 'b', 'c', 'd', 'f'])

    for (const request of requests.slice(1)) request.arrive()
    await settle()
    expect(shown).toEqual(['a', 'b', 'c', 'd', 'f'])
  })

  it('reuses an address, and gives up those longest off screen', async () => {
    const revoke = vi.spyOn(URL, 'revokeObjectURL')
    const urls: string[] = []
    const look = async (id: string) => {
      const stop = watchThumbnail(file(id), (url) => urls.push(url))
      await settle()
      requests.find((request) => request.id === id)?.arrive()
      await settle()
      return stop
    }
    const kept = await look('on-screen')
    for (let n = 0; n <= KEPT_OFF_SCREEN; n++) (await look(`off-${n}`))()
    expect(revoke.mock.calls).toEqual([[urls[1]]])

    requests = []
    await look('off-1')
    await look('on-screen')
    expect(asked()).toEqual([])
    expect(urls.at(-1)).toBe(urls[0])
    await look('off-0')
    expect(asked()).toEqual(['off-0'])
    kept()
  })

  it('waits after being told there were too many requests, then asks again', async () => {
    const shown: string[] = []
    watchThumbnail(file('g'), () => shown.push('g'))
    await settle()
    requests[0]!.refuse()
    await settle()
    watchThumbnail(file('h'), () => shown.push('h'))
    await vi.advanceTimersByTimeAsync(WAIT_AFTER_REFUSAL - 1)
    expect(asked()).toEqual(['g'])

    await vi.advanceTimersByTimeAsync(1)
    expect(asked()).toEqual(['g', 'g', 'h'])
    requests[1]!.arrive()
    await settle()
    expect(shown).toEqual(['g'])
  })
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WAIT_AFTER_REFUSAL, watchThumbnail } from '../src/photos/thumbnails'

type Request = { id: string; arrive: () => void; refuse: () => void }
let requests: Request[] = []

vi.mock('../src/photos/load', () => ({
  loadPhoto: ({ blobId }: { blobId: string }) =>
    new Promise((resolve, reject) => {
      requests.push({
        id: blobId,
        arrive: () => resolve(new Uint8Array([1])),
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

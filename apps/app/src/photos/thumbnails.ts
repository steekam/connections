/**
 * The small photos on cards and rows. Only those on screen are fetched, a few at a time, so that
 * names show at once on a slow line and a long list costs no more data than what is looked at.
 */
import { createEffect, createSignal, untrack } from 'solid-js'
import type { PhotoFile } from './load'
import { photoUrl } from './variants'

const AT_ONCE = 4
/** How many photos no longer on screen are kept ready, for scrolling back to. */
export const KEPT_OFF_SCREEN = 40
/** The server counts requests by the minute. */
export const WAIT_AFTER_REFUSAL = 10_000

type Show = (url: string) => void
type Job = { file: PhotoFile; watchers: Set<Show> }

const urls = new Map<string, string>()
/** Those in `urls` that nothing shows now, the longest unseen first. */
const offScreen = new Set<string>()
const waiting = new Map<string, Job>()
const loading = new Map<string, Job>()
const failed = new Map<string, Job>()
/** Who is showing each photo that is on screen. */
const shown = new Map<string, Set<Show>>()
let held = false

const setAside = (id: string): void => {
  offScreen.add(id)
  if (offScreen.size <= KEPT_OFF_SCREEN) return
  const [oldest] = offScreen
  offScreen.delete(oldest!)
  URL.revokeObjectURL(urls.get(oldest!)!)
  urls.delete(oldest!)
}

const release = (id: string): void => {
  shown.delete(id)
  setAside(id)
}

const pump = (): void => {
  for (const [id, job] of waiting) {
    if (held || loading.size >= AT_ONCE) return
    waiting.delete(id)
    loading.set(id, job)
    void get(id, job)
  }
}

const get = async (id: string, job: Job): Promise<void> => {
  try {
    const { loadPhoto } = await import('./load')
    const url = photoUrl(await loadPhoto(job.file))
    urls.set(id, url)
    shown.set(id, job.watchers)
    for (const show of job.watchers) show(url)
    if (job.watchers.size === 0) release(id)
  } catch (error) {
    const tooMany = (error as { _tag?: string })._tag === 'RateLimited'
    if (!tooMany) console.warn(error)
    if (job.watchers.size > 0) (tooMany ? waiting : failed).set(id, job)
    if (tooMany && !held) {
      held = true
      setTimeout(() => {
        held = false
        pump()
      }, WAIT_AFTER_REFUSAL)
    }
  } finally {
    loading.delete(id)
    pump()
  }
}

globalThis.addEventListener?.('online', () => {
  for (const [id, job] of failed) waiting.set(id, job)
  failed.clear()
  pump()
})

/** Asks for a photo; `show` gets its address once it is here. Returns how to stop asking. */
export const watchThumbnail = (file: PhotoFile, show: Show): (() => void) => {
  const id = file.blobId
  const url = urls.get(id)
  if (url) {
    const watchers = shown.get(id) ?? new Set()
    shown.set(id, watchers.add(show))
    offScreen.delete(id)
    show(url)
    return () => {
      watchers.delete(show)
      if (watchers.size === 0) release(id)
    }
  }
  const job = loading.get(id) ?? waiting.get(id) ?? failed.get(id) ?? { file, watchers: new Set() }
  job.watchers.add(show)
  if (!loading.has(id)) {
    failed.delete(id)
    waiting.set(id, job)
    pump()
  }
  return () => {
    job.watchers.delete(show)
    if (job.watchers.size > 0) return
    waiting.delete(id)
    failed.delete(id)
    if (shown.get(id) === job.watchers) release(id)
  }
}

/** The address of a thumbnail, fetched only while `onScreen` says it can be seen. */
export const useThumbnail = (
  file: () => PhotoFile | undefined,
  onScreen: () => boolean,
): (() => string | undefined) => {
  const [loaded, setLoaded] = createSignal<{ id: string; url: string }>()
  createEffect(
    () => (onScreen() ? file()?.blobId : undefined),
    (id) => {
      if (!id) return undefined
      const stop = watchThumbnail(
        untrack(() => file()!),
        (url) => setLoaded({ id, url }),
      )
      return () => {
        // The address may be given up once nothing shows it.
        setLoaded(undefined)
        stop()
      }
    },
  )
  return () => {
    const got = loaded()
    return got && got.id === file()?.blobId ? got.url : undefined
  }
}

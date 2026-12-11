/**
 * The small photos on cards and rows. Only those on screen are fetched, a few at a time, so that
 * names show at once on a slow line and a long list costs no more data than what is looked at.
 */
import { createEffect, createSignal, untrack } from 'solid-js'
import type { PhotoFile } from './load'
import { jpegUrl } from './portrait'

const AT_ONCE = 4
/** The server counts requests by the minute. */
export const WAIT_AFTER_REFUSAL = 10_000

type Show = (url: string) => void
type Job = { file: PhotoFile; watchers: Set<Show> }

/** Kept until the app is locked or closed, which reloads the page. */
const urls = new Map<string, string>()
const waiting = new Map<string, Job>()
const loading = new Map<string, Job>()
const failed = new Map<string, Job>()
let held = false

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
    const url = jpegUrl(await loadPhoto(job.file))
    urls.set(id, url)
    for (const show of job.watchers) show(url)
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
    show(url)
    return () => {}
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
    (id) =>
      id
        ? watchThumbnail(
            untrack(() => file()!),
            (url) => setLoaded({ id, url }),
          )
        : undefined,
  )
  return () => {
    const id = file()?.blobId
    if (!id) return undefined
    const got = loaded()
    return got?.id === id ? got.url : urls.get(id)
  }
}

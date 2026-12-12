import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { watchForUpdates } from '../src/pwa/update-check'

const MINUTE = 60_000
let page: EventTarget & { visibilityState: DocumentVisibilityState }
let device: { onLine: boolean }
let update: ReturnType<typeof vi.fn<() => Promise<void>>>

const watch = (active: object | null = {}) =>
  watchForUpdates({ active, update } as unknown as ServiceWorkerRegistration)

const show = (state: DocumentVisibilityState) => {
  page.visibilityState = state
  page.dispatchEvent(new Event('visibilitychange'))
}

const comeBack = () => {
  show('hidden')
  show('visible')
}

beforeEach(() => {
  vi.useFakeTimers()
  page = Object.assign(new EventTarget(), { visibilityState: 'visible' as const })
  device = { onLine: true }
  update = vi.fn<() => Promise<void>>(async () => {})
  vi.stubGlobal('document', page)
  vi.stubGlobal('navigator', device)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('coming back to the app checks once', () => {
  watch()
  comeBack()
  expect(update).toHaveBeenCalledTimes(1)
})

test('two returns within five minutes check once, and a later one checks again', () => {
  watch()
  comeBack()
  vi.advanceTimersByTime(5 * MINUTE - 1)
  comeBack()
  expect(update).toHaveBeenCalledTimes(1)
  vi.advanceTimersByTime(1)
  comeBack()
  expect(update).toHaveBeenCalledTimes(2)
})

test('an open, visible app checks every hour, and a hidden one does not', () => {
  watch()
  vi.advanceTimersByTime(60 * MINUTE)
  expect(update).toHaveBeenCalledTimes(1)
  show('hidden')
  vi.advanceTimersByTime(120 * MINUTE)
  expect(update).toHaveBeenCalledTimes(1)
})

test('no check offline', () => {
  watch()
  device.onLine = false
  comeBack()
  expect(update).not.toHaveBeenCalled()
  device.onLine = true
  comeBack()
  expect(update).toHaveBeenCalledTimes(1)
})

test('no check before the first install has finished', () => {
  watch(null)
  comeBack()
  vi.advanceTimersByTime(60 * MINUTE)
  expect(update).not.toHaveBeenCalled()
})

test('a failed check is silent', async () => {
  update.mockRejectedValue(new TypeError('Failed to fetch'))
  watch()
  comeBack()
  await vi.advanceTimersByTimeAsync(0)
  expect(update).toHaveBeenCalledTimes(1)
})

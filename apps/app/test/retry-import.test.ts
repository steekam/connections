import { expect, test, vi } from 'vitest'
import { retryImport } from '../src/support/retry-import'

test('a fetch that fails once is tried again and succeeds', async () => {
  const load = vi.fn<() => Promise<string>>().mockRejectedValueOnce(new Error('dropped'))
  load.mockResolvedValue('screen')
  await expect(retryImport(load)).resolves.toBe('screen')
  expect(load).toHaveBeenCalledTimes(2)
})

test('a fetch that always fails gives up with the last error after two tries', async () => {
  const load = vi.fn<() => Promise<string>>().mockRejectedValue(new Error('offline'))
  await expect(retryImport(load)).rejects.toThrow('offline')
  expect(load).toHaveBeenCalledTimes(2)
}, 10_000)

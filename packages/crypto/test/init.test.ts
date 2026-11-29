// Runs in its own file so that libsodium has not been initialised yet.
import { expect, test } from 'vitest'
import { generateUserMasterKey, init } from '../src/index'

test('calls before init() fail clearly', async () => {
  expect(() => generateUserMasterKey()).toThrow('Call init()')
  await init()
  expect(generateUserMasterKey().disposed).toBe(false)
})

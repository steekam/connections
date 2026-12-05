import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  record: undefined as { treeId?: string; shared?: boolean } | undefined,
}))
const publishFamily = vi.hoisted(() => vi.fn(async () => {}))

vi.mock('../src/state/family', () => ({ currentDevice: () => state.record }))
vi.mock('../src/sharing/invites', () => ({ publishFamily }))

import { keepOnServer } from '../src/sharing/auto'

describe('keepOnServer', () => {
  beforeEach(() => {
    publishFamily.mockClear()
    state.record = undefined
  })

  it('tries again once the family exists after an early call found none', async () => {
    expect(await keepOnServer()).toBe(false)
    state.record = { treeId: 'tree' }
    expect(await keepOnServer()).toBe(true)
    expect(publishFamily).toHaveBeenCalledTimes(1)
  })

  it('skips a family the server already holds', async () => {
    state.record = { treeId: 'tree', shared: true }
    expect(await keepOnServer()).toBe(true)
    expect(publishFamily).not.toHaveBeenCalled()
  })
})

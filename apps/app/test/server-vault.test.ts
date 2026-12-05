import { deriveVaultKey, generateUserMasterKey, init, type LogHead } from '@tawi/crypto'
import { beforeAll, beforeEach, expect, test, vi } from 'vitest'

type Record = { version: number; sealed: Uint8Array }

// The server: one record and compare and set, as the Worker does.
const server = vi.hoisted(() => ({
  record: undefined as Record | undefined,
  /** Runs before the next write is checked: another phone getting there first. */
  beforeWrite: undefined as (() => void) | undefined,
  writes: 0,
}))
const device = vi.hoisted(() => ({ record: {} as { vaultVersion?: number } }))
const umk = vi.hoisted(() => ({ key: undefined as unknown }))

vi.mock('../src/account/api', () => ({
  refusal: (error: { _tag?: string }) => error._tag,
  api: async (call: (client: unknown) => Promise<unknown>) =>
    call({
      vault: {
        get: async () => server.record ?? null,
        put: async ({ payload }: { payload: { expectedVersion: number; sealed: Uint8Array } }) => {
          server.beforeWrite?.()
          server.beforeWrite = undefined
          if ((server.record?.version ?? 0) !== payload.expectedVersion) throw { _tag: 'Conflict' }
          server.writes += 1
          server.record = { version: payload.expectedVersion + 1, sealed: payload.sealed }
          return { version: server.record.version }
        },
      },
    }),
}))
vi.mock('../src/account/account', () => ({
  ensureSession: async () => {},
  vaultKey: () => deriveVaultKey(umk.key as never, 'wanjiru'),
}))
vi.mock('../src/state/family', () => ({
  deviceRecord: () => device.record,
  updateDevice: (patch: object) => Object.assign(device.record, patch),
}))

const { openAccountVault, sealAccountVault, emptyAccountVault, withTreeHead } =
  await import('@tawi/crypto')
const { readServerVault, updateServerVault, VaultRolledBack } =
  await import('../src/sharing/server-vault')

beforeAll(init)
beforeEach(() => {
  umk.key = generateUserMasterKey()
  server.record = undefined
  server.beforeWrite = undefined
  server.writes = 0
  device.record = {}
})

const head = (seq: number, fill: number): LogHead => ({ seq, hash: new Uint8Array(32).fill(fill) })
const heads = (vault: { trees: { treeId: string; head: LogHead }[] }) =>
  vault.trees.map((tree) => [tree.treeId, tree.head.seq])

test('the server holds only a sealed record, and the first write creates it', async () => {
  await updateServerVault((vault) => withTreeHead(vault, 'tree-1', head(2, 1)))
  expect(server.record!.version).toBe(1)
  expect(new TextDecoder().decode(server.record!.sealed)).not.toContain('tree-1')
  expect(heads((await readServerVault()).vault)).toEqual([['tree-1', 2]])
})

test('a write that lost a race reads the other phone’s record and merges, keeping both', async () => {
  await updateServerVault((vault) => withTreeHead(vault, 'tree-1', head(2, 1)))
  // Another phone writes tree-2 between this phone's read and its write.
  server.beforeWrite = () => {
    const key = deriveVaultKey(umk.key as never, 'wanjiru')
    const other = withTreeHead(
      openAccountVault(key, server.record!.sealed).vault,
      'tree-2',
      head(1, 2),
    )
    server.record = { version: 2, sealed: sealAccountVault(key, 2, other) }
  }
  await updateServerVault((vault) => withTreeHead(vault, 'tree-1', head(5, 3)))
  expect(server.record!.version).toBe(3)
  expect(heads((await readServerVault()).vault)).toEqual([
    ['tree-1', 5],
    ['tree-2', 1],
  ])
})

test('nothing is written when the head is already there', async () => {
  await updateServerVault((vault) => withTreeHead(vault, 'tree-1', head(2, 1)))
  await updateServerVault((vault) => withTreeHead(vault, 'tree-1', head(2, 1)))
  await updateServerVault((vault) => withTreeHead(vault, 'tree-1', head(1, 9)))
  expect(server.writes).toBe(1)
})

test('an older record than this phone has seen is refused', async () => {
  await updateServerVault((vault) => withTreeHead(vault, 'tree-1', head(2, 1)))
  const first = server.record!
  await updateServerVault((vault) => withTreeHead(vault, 'tree-1', head(4, 1)))
  // The server shows version 1 again, to hide the newer head.
  server.record = first
  await expect(readServerVault()).rejects.toBeInstanceOf(VaultRolledBack)
})

test('a record shown under another version number is refused', async () => {
  await updateServerVault((vault) => withTreeHead(vault, 'tree-1', head(2, 1)))
  server.record = { version: 7, sealed: server.record!.sealed }
  await expect(readServerVault()).rejects.toBeInstanceOf(VaultRolledBack)
})

test('a fork in what two phones saw stops the merge', async () => {
  const key = deriveVaultKey(umk.key as never, 'wanjiru')
  server.record = {
    version: 1,
    sealed: sealAccountVault(key, 1, withTreeHead(emptyAccountVault(), 'tree-1', head(3, 1))),
  }
  await expect(
    updateServerVault((vault) => withTreeHead(vault, 'tree-1', head(3, 2))),
  ).rejects.toThrow()
})

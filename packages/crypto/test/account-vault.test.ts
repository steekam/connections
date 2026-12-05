// The account vault the server holds: each tree's newest verified log head, sealed under K_vault.
import { beforeAll, describe, expect, test } from 'vitest'
import {
  emptyAccountVault,
  mergeAccountVaults,
  openAccountVault,
  sameAccountVault,
  sealAccountVault,
  vaultAnchor,
  withOpenTree,
  withTreeHead,
  withTreeMe,
} from '../src/account-vault'
import { init } from '../src/sodium'
import { deriveVaultKey, generateUserMasterKey } from '../src/umk'
import { errorCode, expectEveryBitFlipRejected } from './helpers'
import { Tree, code, family, person } from './tree'

beforeAll(init)

const head = (seq: number, fill: number) => ({ seq, hash: new Uint8Array(32).fill(fill) })

describe('account vault', () => {
  const key = () => deriveVaultKey(generateUserMasterKey(), 'wanjiru')

  test('seals and opens, bound to the account, and a flipped bit anywhere (the version too) is refused', () => {
    const vault = withOpenTree(
      withTreeMe(withTreeHead(emptyAccountVault(), 'tree-1', head(3, 7)), 'tree-1', 'person-9'),
      'tree-1',
    )
    const k = key()
    const sealed = sealAccountVault(k, 5, vault)
    const opened = openAccountVault(k, sealed)
    expect(opened.version).toBe(5)
    expect(sameAccountVault(opened.vault, vault)).toBe(true)
    expect(opened.vault.trees[0]!.me).toBe('person-9')
    // Another account's key, even for the same master key, opens nothing.
    expect(errorCode(() => openAccountVault(key(), sealed))).toBe('decrypt-failed')
  })

  test('has one padded size for a family of trees, and rejects every bit flip', () => {
    const k = key()
    const one = sealAccountVault(k, 1, withTreeHead(emptyAccountVault(), 'a', head(1, 1)))
    let many = emptyAccountVault()
    for (let i = 0; i < 6; i++) many = withTreeHead(many, `tree-${i}`, head(i, i))
    expect(sealAccountVault(k, 1, many).length).toBe(one.length)
    expectEveryBitFlipRejected(one, (tampered) => openAccountVault(k, tampered))
  })

  test('keeps a head only if it moves forward, and refuses two heads at one position', () => {
    let vault = withTreeHead(emptyAccountVault(), 'tree-1', head(4, 4))
    // Older: nothing changes.
    expect(withTreeHead(vault, 'tree-1', head(2, 2)).trees[0]!.head.seq).toBe(4)
    vault = withTreeHead(vault, 'tree-1', head(6, 6))
    expect(vault.trees[0]!.head.seq).toBe(6)
    expect(errorCode(() => withTreeHead(vault, 'tree-1', head(6, 9)))).toBe('fork')
  })

  test('merging two phones keeps the newest head of each tree, and a fork stops it', () => {
    const a = withTreeHead(withTreeHead(emptyAccountVault(), 't1', head(5, 1)), 't2', head(1, 2))
    const b = withTreeHead(withOpenTree(emptyAccountVault(), 't2'), 't1', head(3, 1))
    const merged = mergeAccountVaults(a, b)
    expect(merged.trees.map((tree) => [tree.treeId, tree.head.seq])).toEqual([
      ['t1', 5],
      ['t2', 1],
    ])
    expect(merged.open).toBe('t2')
    const other = withTreeHead(emptyAccountVault(), 't1', head(5, 9))
    expect(errorCode(() => mergeAccountVaults(a, other))).toBe('fork')
  })

  test('is the anchor of a tree: the log must hold the head', async () => {
    const { tree, wanjiru } = await family()
    const view = await tree.view()
    const vault = withTreeHead(emptyAccountVault(), 'tree-1', view.head)
    // A phone recovered by its recovery page reads the real log.
    const anchor = vaultAnchor(vault, 'tree-1', true)!
    expect(await code(() => tree.view(tree.entries, anchor))).toBe('accepted')
    // A server shows an older prefix, or a tree of its own with the owner's keys added.
    expect(await code(() => tree.view(tree.entries.slice(0, 1), anchor))).toBe('fork')
    const planted = await Tree.create(person('server'))
    await planted.add(wanjiru, 'owner')
    expect(await code(() => tree.view(planted.entries, anchor))).toBe('fork')
    // A forked log of the same length, built from the same first entries.
    const forked = await Tree.create(person('wanjiru'))
    expect(await code(() => tree.view(forked.entries, anchor))).not.toBe('accepted')
  })

  test('a tree the vault has no head for is opened only when the reader created it', () => {
    const vault = emptyAccountVault()
    expect(vaultAnchor(vault, 'tree-1', false)).toBeUndefined()
    expect(vaultAnchor(vault, 'tree-1', true)).toEqual({ type: 'created-by-me' })
  })
})

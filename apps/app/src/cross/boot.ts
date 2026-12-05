/** After unlock: load what the cross-family screens need, then bring other families up to date. */
import { deviceRecord } from '../state/family'
import { learnFromOpenFamily, refreshFamily, snapshotOpenFamily } from './actions'
import { searchMatches, startCross } from './state'

let booted: string | undefined

export const bootCross = async (): Promise<void> => {
  const treeId = deviceRecord()?.treeId
  if (!treeId || booted === treeId) return
  booted = treeId
  try {
    await startCross()
    if (deviceRecord()?.shared) await snapshotOpenFamily()
    await learnFromOpenFamily()
    searchMatches()
    for (const held of deviceRecord()?.others ?? []) {
      await refreshFamily(held.treeId).catch((error: unknown) => console.warn(error))
    }
  } catch (error) {
    booted = undefined
    console.warn(error)
  }
}

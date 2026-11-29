/** An invite opened before there is an account to join with. Lost on reload: open the link again. */
import type { PendingJoin } from '../data/tree-repo'

let pending: PendingJoin | undefined

export const pendingJoin = (): PendingJoin | undefined => pending

export const keepJoin = (join: PendingJoin | undefined): void => {
  pending = join
}

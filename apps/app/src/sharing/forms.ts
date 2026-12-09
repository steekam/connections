/** "Ask for their side": making and cancelling links. What comes back is in `answers.ts`. */
import type { FormLinkId, TreeId as ApiTreeId } from '@tawi/api-contract'
import { createFormLink, init, sealFormLinkRecord } from '@tawi/crypto'
import { newId, type PersonId } from '@tawi/domain'
import { ensureSession, vaultKey } from '../account/account'
import { api } from '../account/api'
import { shortName } from '../data/words'
import { currentDevice, currentState, updateDevice } from '../state/family'
import { publishFamily } from './invites'

/**
 * The link to send. Its secret key and the person it is about stay on this phone, and go to the
 * server only sealed, for the account's other phones.
 */
export const askTheirSide = async (anchorId: PersonId): Promise<string> => {
  await publishFamily()
  await init()
  await ensureSession()
  const treeId = currentDevice()!.treeId!
  const id = newId('tree')
  const { fragment, secret, tokenHash } = await createFormLink(shortName(currentState(), anchorId))
  const key = vaultKey()
  let record: Uint8Array
  try {
    record = sealFormLinkRecord(key, id, { secret, treeId, anchorId })
  } finally {
    key.dispose()
  }
  const { expiresAt } = await api((c) =>
    c.forms.create({
      payload: {
        id: id as unknown as FormLinkId,
        treeId: treeId as unknown as ApiTreeId,
        tokenHash,
        record,
      },
    }),
  )
  updateDevice({
    formLinks: [...(currentDevice()!.formLinks ?? []), { id, secret, treeId, anchorId, expiresAt }],
  })
  return `${window.location.origin}/f#${fragment}`
}

/** Stops the link and deletes what was sent to it. */
export const cancelFormLink = async (id: string): Promise<void> => {
  await ensureSession()
  await api((c) => c.forms.cancel({ params: { linkId: id as unknown as FormLinkId } }))
  updateDevice({ formLinks: currentDevice()!.formLinks!.filter((link) => link.id !== id) })
}

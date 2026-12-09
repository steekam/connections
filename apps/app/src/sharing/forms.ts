/** "Ask for their side": making and cancelling links, and collecting what relatives send back. */
import type { FormLinkId, TreeId as ApiTreeId } from '@tawi/api-contract'
import { createFormLink, init, openFormAnswer } from '@tawi/crypto'
import { newId, type PersonId } from '@tawi/domain'
import { ensureSession } from '../account/account'
import { api } from '../account/api'
import { shortName } from '../data/words'
import { currentDevice, currentState, updateDevice } from '../state/family'
import { publishFamily } from './invites'

/** The link to send. Its secret key and the person it is about stay on this phone. */
export const askTheirSide = async (anchorId: PersonId): Promise<string> => {
  await publishFamily()
  await init()
  await ensureSession()
  const treeId = currentDevice()!.treeId!
  const id = newId('tree')
  const { fragment, secret, tokenHash } = await createFormLink(shortName(currentState(), anchorId))
  const { expiresAt } = await api((c) =>
    c.forms.create({
      payload: {
        id: id as unknown as FormLinkId,
        treeId: treeId as unknown as ApiTreeId,
        tokenHash,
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

/** The names relatives typed on the answers waiting for the open family. */
export const waitingAnswers = async (): Promise<string[]> => {
  const device = currentDevice()!
  const links = new Map(
    (device.formLinks ?? [])
      .filter((link) => link.treeId === device.treeId)
      .map((link) => [link.id, link]),
  )
  if (links.size === 0) return []
  await init()
  await ensureSession()
  const answers = await api((c) => c.forms.collect())
  return answers.flatMap(({ linkId, sealed }) => {
    const link = links.get(linkId)
    if (!link) return []
    try {
      return [openFormAnswer(link.secret, sealed).from]
    } catch (error) {
      // Anyone holding the link can send bytes that do not open. One of those hides nothing else.
      console.warn(error)
      return []
    }
  })
}

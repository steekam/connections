/**
 * What Home asks every few seconds. It fetches only the ids of the answers on the server, and
 * downloads the answers themselves when there is one it has not downloaded yet.
 */
import { ensureSession, signer } from '../account/account'
import { api } from '../account/api'
import { currentDevice } from '../state/family'
import { collectAnswers, type Answers } from './answers'
import { engine } from './live'

/** Per family, since an answer is only opened while its own family is. */
const last = new Map<string, { ids: Set<string>; locked: string[] }>()

export const lookForAnswers = async (): Promise<Answers> => {
  const treeId = currentDevice()!.treeId!
  const before = last.get(treeId)
  let ids: readonly string[] | undefined
  try {
    await ensureSession()
    ids = await api((c) => c.forms.waiting())
  } catch (error) {
    // Offline, or signed out: what was collected before can still be shown.
    console.warn(error)
  }
  let download = ids?.some((id) => !before?.ids.has(id)) ?? false
  // Answers this account could not open are downloaded again once it may see family details.
  if (ids && before?.locked.length) {
    const { membership } = await engine()
    download ||= !!membership.current().view.member(signer().accountId)?.details
  }
  const answers = await collectAnswers(download)
  if (answers.downloaded) {
    last.set(treeId, { ids: new Set(answers.downloaded), locked: answers.locked })
    return answers
  }
  // With the drop box empty, nobody is left waiting behind the lock.
  return { ...answers, locked: ids?.length === 0 ? [] : (before?.locked ?? []) }
}

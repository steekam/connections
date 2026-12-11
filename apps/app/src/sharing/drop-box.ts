/**
 * Between the server's drop box and the family's inbox, for `answers.ts`. An answer stays on the
 * server until its suggestion is in the inbox as this phone has stored it. Until then this phone
 * also keeps its own copy, so it can be reviewed with no connection.
 */
import { openFormLinkRecord } from '@tawi/crypto'
import type { PersonId, ReviewRecord, Suggestion, SuggestionId, SuggestionView } from '@tawi/domain'
import { vaultKey } from '../account/account'
import { api, refusal } from '../account/api'
import type { CollectedAnswer } from '../data/tree-repo'
import { currentDevice, updateDevice } from '../state/family'

type Link = { secret: string; anchorId: PersonId }

/**
 * The links of the open family that this phone can use: those it made, and those another phone of
 * this account made, read from the sealed record that came with the answer.
 */
export const linksFor = (
  answers: readonly { linkId: string; record: Uint8Array | null }[],
): Map<string, Link> => {
  const { treeId, formLinks = [] } = currentDevice()!
  const links = new Map<string, Link>(
    formLinks.filter((link) => link.treeId === treeId).map((link) => [link.id, link]),
  )
  const key = vaultKey()
  try {
    for (const { linkId, record } of answers) {
      if (links.has(linkId) || !record) continue
      try {
        const opened = openFormLinkRecord(key, linkId, record)
        if (opened.treeId === treeId) {
          links.set(linkId, { secret: opened.secret, anchorId: opened.anchorId as PersonId })
        }
      } catch (error) {
        console.warn(error)
      }
    }
  } finally {
    key.dispose()
  }
  return links
}

/** Collected here for the open family, and not yet confirmed by its inbox. */
export const collected = (): CollectedAnswer[] =>
  (currentDevice()!.formAnswers ?? []).filter((answer) => answer.treeId === currentDevice()!.treeId)

/** Keeps a copy of each, unless one is already kept: the first copy is the one that is posted. */
export const keep = (suggestions: readonly Suggestion[], held: ReadonlySet<SuggestionId>): void => {
  const { treeId, formAnswers = [] } = currentDevice()!
  const added = suggestions.filter(
    (suggestion) => !formAnswers.some((answer) => answer.suggestion.id === suggestion.id),
  )
  if (added.length === 0) return
  updateDevice({
    formAnswers: [
      ...formAnswers,
      ...added.map((suggestion) => ({
        treeId: treeId!,
        suggestion,
        held: held.has(suggestion.id),
      })),
    ],
  })
}

/**
 * Records that the suggestion is decided, keeping a copy again if the inbox already had it: the
 * review is not in the stored inbox until the server sends it back. `unsentReview` is left out
 * once the review is queued.
 */
export const markReviewed = (suggestion: Suggestion, unsentReview?: ReviewRecord): void => {
  const { treeId, formAnswers = [] } = currentDevice()!
  const kept = formAnswers.find((answer) => answer.suggestion.id === suggestion.id)
  updateDevice({
    formAnswers: [
      ...formAnswers.filter((answer) => answer !== kept),
      {
        treeId: treeId!,
        suggestion,
        held: kept?.held,
        reviewed: true,
        ...(unsentReview ? { unsentReview } : {}),
      },
    ],
  })
}

/**
 * Drops what the inbox now holds: this phone's copy, then the server's. A copy that was reviewed
 * here stays until the inbox has the review too, so that it is not offered again.
 */
export const release = async (
  inbox: ReadonlyMap<SuggestionId, SuggestionView>,
  onServer: readonly { answerId: string; suggestionId: SuggestionId }[],
): Promise<void> => {
  const all = currentDevice()!.formAnswers ?? []
  const still = all.filter(({ suggestion, reviewed }) => {
    const view = inbox.get(suggestion.id)
    return !view || (reviewed && view.status === 'pending')
  })
  if (still.length < all.length) updateDevice({ formAnswers: still })
  for (const { answerId, suggestionId } of onServer) {
    if (!inbox.has(suggestionId)) continue
    try {
      await api((c) => c.forms.deleteAnswer({ params: { answerId } }))
    } catch (error) {
      // Another phone of this account got there first.
      if (refusal(error) !== 'NotFound') throw error
    }
  }
}

/** What a relative sent back through a keeper's link, turned into an ordinary suggestion. */
import { Result, Schema } from 'effect'
import { randomIds, type IdSource } from './ids'
import { personName } from './names'
import { createPerson } from './person'
import {
  proposeSuggestion,
  type ProposeInput,
  type Suggestion,
  type SuggestionError,
} from './suggestions'

/** As much as the relative's page sends. */
export const MAX_ANSWER_NAME = 60

const Answer = Schema.Struct({
  from: Schema.Trim.check(Schema.isNonEmpty(), Schema.isMaxLength(MAX_ANSWER_NAME)),
})

const decodeAnswer = Schema.decodeUnknownResult(Answer)

/**
 * The one name in an answer becomes a new person; the last word is taken as the family name.
 * `id` must be the same each time one answer is collected, so that it is listed once.
 */
export const suggestionFromAnswer = (
  answer: unknown,
  input: Pick<ProposeInput, 'id' | 'proposedBy' | 'proposerRole' | 'createdAt'>,
  ids: IdSource = randomIds,
): Result.Result<Suggestion, SuggestionError> => {
  const decoded = decodeAnswer(answer)
  if (Result.isFailure(decoded)) return Result.fail({ code: 'bad-answer' })
  const { from } = decoded.success
  const words = from.split(/\s+/)
  const family = words.length > 1 ? words.pop() : undefined
  const {
    createdBy: _by,
    createdAt: _at,
    ...draft
  } = createPerson(
    {
      names: [personName({ given: words.join(' '), family })],
      createdBy: input.proposedBy,
      createdAt: input.createdAt,
    },
    ids,
  )
  return proposeSuggestion({
    ...input,
    source: 'form',
    changes: [{ op: 'addPerson', draft }],
    evidence: { name: from },
  })
}

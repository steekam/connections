/** What a relative sent back through a keeper's link, turned into an ordinary suggestion. */
import { Result, Schema } from 'effect'
import { createUnion, parentLink } from './commands'
import { randomIds, type IdSource, type PersonId, type UnionId } from './ids'
import { personName } from './names'
import { createPerson } from './person'
import { readDate } from './read-date'
import { Sex } from './records'
import {
  proposeSuggestion,
  type Change,
  type ProposeInput,
  type Suggestion,
  type SuggestionError,
} from './suggestions'

/** As much as the relative's page sends. */
export const MAX_ANSWER_NAME = 60
export const MAX_ANSWER_PEOPLE = 30
export const MAX_ANSWER_DATE = 60
export const MAX_ANSWER_NOTE = 500
export const MAX_ANSWER_PHOTOS = 3

/** In an answer, the person the link was made for. The relative's page never learns their id. */
export const ANCHOR_KEY = 'anchor'

const Name = Schema.Trim.check(Schema.isNonEmpty(), Schema.isMaxLength(MAX_ANSWER_NAME))
/** Names one person within one answer. */
const Key = Schema.String.check(Schema.isNonEmpty(), Schema.isMaxLength(16))
/** A date as the relative wrote it: "about 1975". */
const Written = Schema.String.check(Schema.isMaxLength(MAX_ANSWER_DATE))
const atMost = Schema.isMaxLength(MAX_ANSWER_PEOPLE)

const Answer = Schema.Struct({
  /** The name the relative typed for themselves. */
  from: Name,
  /** Anything else the relative wants to say. Plain text. */
  note: Schema.optionalKey(Schema.Trim.check(Schema.isMaxLength(MAX_ANSWER_NOTE))),
  people: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        key: Key,
        name: Name,
        sex: Schema.optionalKey(Sex),
        born: Schema.optionalKey(Written),
        died: Schema.optionalKey(Written),
      }),
    ).check(atMost),
  ),
  unions: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        partners: Schema.Tuple([Key, Key]),
        /** 1 = the first spouse of the first partner. */
        rank: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThan(0))),
      }),
    ).check(atMost),
  ),
  /** One entry per child. Two parents who are partners above put the child in their house. */
  children: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        child: Key,
        parents: Schema.Array(Key).check(Schema.isMinLength(1), Schema.isMaxLength(2)),
      }),
    ).check(atMost),
  ),
  /** One photo of a person, sent as a file of its own. `id` and `hash` find it and check it. */
  photos: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        of: Key,
        id: Schema.String.check(Schema.isMaxLength(64)),
        hash: Schema.String.check(Schema.isMaxLength(64)),
      }),
    ).check(Schema.isMaxLength(MAX_ANSWER_PHOTOS)),
  ),
})
export type FormAnswer = typeof Answer.Type

const decodeAnswer = Schema.decodeUnknownResult(Answer)

const distinct = (values: readonly string[]) => new Set(values).size === values.length

const pair = (a: string, b: string) => [a, b].sort().join(' ')

/** Every key names one person, and every marriage and child points at people who are named. */
const hangsTogether = ({
  people = [],
  unions = [],
  children = [],
  photos = [],
}: FormAnswer): boolean => {
  const keys = [ANCHOR_KEY, ...people.map((p) => p.key)]
  const known = (named: readonly string[]) =>
    distinct(named) && named.every((key) => keys.includes(key))
  return (
    distinct(keys) &&
    unions.every((u) => known(u.partners)) &&
    distinct(unions.map((u) => pair(...u.partners))) &&
    children.every((c) => known([c.child, ...c.parents])) &&
    distinct(children.map((c) => c.child)) &&
    known(photos.map((photo) => photo.of))
  )
}

type AnswerPerson = NonNullable<FormAnswer['people']>[number]

/** Only a date that can be read records a death: "still alive" must not. */
const readDeath = (written = '') => {
  const date = readDate(written)
  return date?.kind === 'unknown' ? undefined : date
}

/** The last word is taken as the family name. */
const draftPerson = (
  { name, sex, born = '', died }: Omit<AnswerPerson, 'key'>,
  input: Pick<ProposeInput, 'proposedBy' | 'createdAt'>,
  ids: IdSource,
) => {
  const words = name.split(/\s+/)
  const family = words.length > 1 ? words.pop() : undefined
  const birth = readDate(born)
  const death = readDeath(died)
  const {
    createdBy: _by,
    createdAt: _at,
    ...draft
  } = createPerson(
    {
      names: [personName({ given: words.join(' '), family })],
      ...(sex ? { sex } : {}),
      ...(birth ? { birth } : {}),
      ...(death ? { death } : {}),
      createdBy: input.proposedBy,
      createdAt: input.createdAt,
    },
    ids,
  )
  return draft
}

/**
 * Everyone in an answer becomes a new person, then come the marriages, then the parent links. An
 * answer that names nobody asks for the relative themselves to be added.
 * `id` must be the same each time one answer is collected, so that it is listed once.
 */
export const suggestionFromAnswer = (
  answer: unknown,
  input: Pick<ProposeInput, 'id' | 'proposedBy' | 'proposerRole' | 'createdAt'> & {
    /** The person the link was made for. */
    anchorId: PersonId
  },
  ids: IdSource = randomIds,
): Result.Result<Suggestion, SuggestionError> => {
  const decoded = decodeAnswer(answer)
  if (Result.isFailure(decoded) || !hangsTogether(decoded.success)) {
    return Result.fail({ code: 'bad-answer' })
  }
  const { from, note, people = [], unions = [], children = [] } = decoded.success
  const { anchorId, ...proposal } = input
  const idOf = new Map<string, PersonId>([[ANCHOR_KEY, anchorId]])
  const changes: Change[] = (people.length > 0 ? people : [{ key: '', name: from }]).map(
    (person: AnswerPerson) => {
      const draft = draftPerson(person, input, ids)
      idOf.set(person.key, draft.id)
      return { op: 'addPerson', draft }
    },
  )
  const houses = new Map<string, UnionId>()
  for (const { partners, rank } of unions) {
    const id = ids.next('union')
    houses.set(pair(...partners), id)
    changes.push({
      op: 'addUnion',
      draft: createUnion(idOf.get(partners[0])!, idOf.get(partners[1])!, {
        id,
        ...(rank ? { rankForA: rank } : {}),
      }),
    })
  }
  for (const { child, parents } of children) {
    const unionId = parents.length === 2 ? houses.get(pair(parents[0]!, parents[1]!)) : undefined
    for (const parent of parents) {
      changes.push({
        op: 'addParentLink',
        draft: parentLink(idOf.get(child)!, idOf.get(parent)!, {
          id: ids.next('parentLink'),
          ...(unionId ? { unionId } : {}),
        }),
      })
    }
  }
  const text = [
    note,
    ...people.flatMap(({ name, died = '' }) =>
      died.trim() && !readDeath(died) ? [`${name}, died: “${died.trim()}”`] : [],
    ),
  ]
    .filter(Boolean)
    .join('\n')
  return proposeSuggestion({
    ...proposal,
    source: 'form',
    changes,
    evidence: { name: from, ...(text ? { text } : {}) },
  })
}

export type AnswerPhoto = { personId: PersonId; id: string; hash: string }

/**
 * The photos in an answer, and who each is of. `suggestion` is what `suggestionFromAnswer` made of
 * it, perhaps on another phone: it names people with ids of its own, in the answer's order.
 */
export const photosInAnswer = (
  answer: unknown,
  suggestion: Pick<Suggestion, 'changes'>,
  anchorId: PersonId,
): AnswerPhoto[] => {
  const decoded = decodeAnswer(answer)
  if (Result.isFailure(decoded) || !hangsTogether(decoded.success)) return []
  const { people = [], photos = [] } = decoded.success
  const added = suggestion.changes.flatMap((change) =>
    change.op === 'addPerson' ? [change.draft.id] : [],
  )
  return photos.flatMap(({ of, id, hash }) => {
    const personId =
      of === ANCHOR_KEY ? anchorId : added[people.findIndex((person) => person.key === of)]
    return personId ? [{ personId, id, hash }] : []
  })
}

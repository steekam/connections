/** What the add and edit forms hold, and the commands they turn into. */
import {
  addSource,
  chain,
  createPerson,
  editPerson,
  newId,
  personDetails,
  primaryName,
  randomIds,
  setLifeMoment,
  type FuzzyDate,
  type LifeMoment,
  type LifeStatus,
  type Person,
  type PersonId,
  type PlaceholderInput,
  type Sex,
  type Step,
  type TreeState,
} from '@tawi/domain'
import { Result } from 'effect'
import {
  dateFormOf,
  nameFormOf,
  nameFromForm,
  parseDate,
  type DateForm,
  type NameForm,
} from './forms'

export type PersonDraft = {
  name: NameForm
  sex: Sex
  lifeStatus: LifeStatus
  birth: DateForm
  birthPlace: string
  death: DateForm
  deathPlace: string
  clan: string
  /** Who gave this information, e.g. "Grandmother Njeri". */
  toldBy: string
}

export const draftOf = (state: TreeState | undefined, id?: PersonId): PersonDraft => {
  const person = id ? state?.persons[id] : undefined
  const details = state && id ? personDetails(state, id) : undefined
  return {
    name: nameFormOf(person && primaryName(person)),
    sex: person?.sex ?? 'unknown',
    lifeStatus: person?.lifeStatus ?? 'unknown',
    birth: dateFormOf(details?.birth.date),
    birthPlace: details?.birth.place?.name ?? '',
    death: dateFormOf(details?.death.date),
    deathPlace: details?.death.place?.name ?? '',
    clan: person?.facts['clan'] ?? '',
    toldBy: '',
  }
}

export type DraftErrors = { name?: string; birth?: string; death?: string }

type Dates = Record<LifeMoment, FuzzyDate | null | undefined>

type Checked = Result.Result<Dates, DraftErrors>

const check = (
  draft: PersonDraft,
  nameNeeded: boolean,
  previous?: { birth?: FuzzyDate; death?: FuzzyDate },
): Checked => {
  const errors: DraftErrors = {}
  if (nameNeeded && !nameFromForm(draft.name)) errors.name = 'Type a first name.'
  const birth = parseDate(draft.birth, previous?.birth)
  const death = parseDate(draft.death, previous?.death)
  if (Result.isFailure(birth)) errors.birth = birth.failure
  if (draft.lifeStatus === 'deceased' && Result.isFailure(death)) errors.death = death.failure
  if (errors.name || errors.birth || errors.death) return Result.fail(errors)
  return Result.succeed({
    birth: Result.isSuccess(birth) ? birth.success : undefined,
    death: Result.isSuccess(death) ? death.success : undefined,
  })
}

const cite = (id: PersonId, toldBy: string): Step[] => {
  const title = toldBy.trim()
  if (!title) return []
  return [
    (state) => {
      const known = Object.values(state.sources).find((s) => s.title === title && s.kind === 'oral')
      const sourceId = known?.id ?? newId('source')
      const citations = state.persons[id]?.citations ?? []
      if (citations.some((c) => c.sourceId === sourceId)) return Result.succeed(state)
      return chain(state, [
        ...(known
          ? []
          : [(s: TreeState) => addSource(s, { id: sourceId, title, kind: 'oral', mediaIds: [] })]),
        (s) => editPerson(s, id, { citations: [...citations, { sourceId, quality: 'hearsay' }] }),
      ])
    },
  ]
}

const moment =
  (id: PersonId, type: LifeMoment, date: FuzzyDate | null | undefined, placeName?: string): Step =>
  (state) =>
    setLifeMoment(
      state,
      id,
      type,
      {
        ...(date === undefined ? {} : { date }),
        ...(placeName === undefined ? {} : { placeName }),
      },
      randomIds,
    )

export type NewPerson = Result.Result<{ person: Person; details: Step[] }, DraftErrors>

/** A new person, plus the steps to run once the person is in the tree. */
export const newPerson = (draft: PersonDraft, stamp: PlaceholderInput): NewPerson => {
  const checked = check(draft, true)
  if (Result.isFailure(checked)) return Result.fail(checked.failure)
  const clan = draft.clan.trim()
  const person = createPerson({
    names: [nameFromForm(draft.name)!],
    sex: draft.sex,
    lifeStatus: draft.lifeStatus,
    ...(clan ? { facts: { clan } } : {}),
    ...stamp,
  })
  const died = draft.lifeStatus === 'deceased'
  return Result.succeed({
    person,
    details: [
      moment(person.id, 'birth', checked.success.birth, draft.birthPlace),
      ...(died ? [moment(person.id, 'death', checked.success.death, draft.deathPlace)] : []),
      ...cite(person.id, draft.toldBy),
    ],
  })
}

export type PersonEdit = Result.Result<{ steps: Step[] }, DraftErrors>

/** Only what the person changed on the form, so nothing else in the tree is rewritten. */
export const editsOf = (state: TreeState, id: PersonId, draft: PersonDraft): PersonEdit => {
  const person = state.persons[id]!
  const before = draftOf(state, id)
  const details = personDetails(state, id)
  const checked = check(draft, !person.isPlaceholder, {
    ...(details.birth.date ? { birth: details.birth.date } : {}),
    ...(details.death.date ? { death: details.death.date } : {}),
  })
  if (Result.isFailure(checked)) return Result.fail(checked.failure)

  const previous = primaryName(person)
  const name = nameFromForm(draft.name, previous)
  const nameChanged = JSON.stringify(name?.parts) !== JSON.stringify(previous?.parts)
  if (!name && previous) return Result.fail({ name: 'Type a name.' })
  const nameId = person.primaryNameId ?? newId('name')
  const clan = draft.clan.trim()

  const patch = {
    ...(name && nameChanged
      ? { names: { [nameId]: name }, primaryNameId: nameId, isPlaceholder: false }
      : {}),
    ...(draft.sex === before.sex ? {} : { sex: draft.sex }),
    ...(draft.lifeStatus === before.lifeStatus ? {} : { lifeStatus: draft.lifeStatus }),
    ...(clan === before.clan ? {} : { facts: { clan: clan || null } }),
  }

  const changedMoment = (type: LifeMoment): Step[] => {
    const placeKey = type === 'birth' ? 'birthPlace' : 'deathPlace'
    const place = draft[placeKey].trim() === before[placeKey] ? undefined : draft[placeKey]
    const date = checked.success[type]
    return date === undefined && place === undefined ? [] : [moment(id, type, date, place)]
  }

  // Someone marked living has no death to record.
  const revived = draft.lifeStatus === 'living' && before.lifeStatus === 'deceased'
  return Result.succeed({
    steps: [
      ...(Object.keys(patch).length > 0 ? [(s: TreeState) => editPerson(s, id, patch)] : []),
      ...changedMoment('birth'),
      ...(draft.lifeStatus === 'deceased' ? changedMoment('death') : []),
      ...(revived ? [moment(id, 'death', null, '')] : []),
      ...cite(id, draft.toldBy),
    ],
  })
}

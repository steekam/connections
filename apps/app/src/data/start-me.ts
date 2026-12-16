/** The first person in a new family, made in one tap from what sign-up asked: a name and a sex. */
import { addPerson, chain, type TreeState } from '@tawi/domain'
import { Result } from 'effect'
import { change, deviceRecord, setMe, stamp, startFamily, updateDevice } from '../state/family'
import { settings } from '../state/settings'
import { draftOf, newPerson } from './person-draft'

/** True when sign-up gave this phone enough to make the person without a form. */
export const canStartWithMe = (): boolean =>
  deviceRecord()?.selfSex !== undefined && Boolean(deviceRecord()?.name?.trim())

/** Starts the family and returns where to go next, or nothing when it could not. */
export const startWithMe = (): string | undefined => {
  const record = deviceRecord()
  const given = record?.name?.trim()
  if (!record?.selfSex || !given) return undefined
  const entry = newPerson(
    { ...draftOf(undefined), name: { given }, sex: record.selfSex, lifeStatus: 'living' },
    stamp(),
  )
  if (Result.isFailure(entry)) return undefined
  const { person } = entry.success
  startFamily(`${given}’s family`)
  const step = (state: TreeState) =>
    chain(state, [
      (s) => addPerson(s, person),
      (s) => Result.succeed({ ...s, meta: { ...s.meta, rootPersonId: person.id } }),
    ])
  if (Result.isFailure(change(`Added ${given} to the family.`, step))) return undefined
  setMe(person.id)
  updateDevice({ guide: true, selfSex: undefined })
  return settings().simpleMode ? `/family/person/${person.id}` : '/family/tree'
}

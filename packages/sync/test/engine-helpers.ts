import { init } from '@tawi/crypto'
import {
  addPerson,
  createPerson,
  editPerson,
  newId,
  personName,
  setLifeMoment,
  exactDate,
  randomIds,
  type PersonId,
  type TreeState,
} from '@tawi/domain'
import { beforeAll } from 'vitest'
import {
  createDevice,
  createFakeServer,
  createFamily,
  person,
  sync,
  type Device,
} from '../src/testing'

export const ready = (): void => {
  beforeAll(() => init())
}

/** A server, a tree, and its owner's phone, connected. */
export const setUp = async () => {
  const server = createFakeServer('00000000000000000000000TRE')
  const family = await createFamily(server, '00000000000000000000000TRE')
  const owner = await createDevice(server, family, family.owner)
  return { server, family, owner }
}

export const join = async (
  { server, family }: Awaited<ReturnType<typeof setUp>>,
  role: 'owner' | 'editor' | 'viewer',
  details = role !== 'viewer',
): Promise<Device> => {
  const who = person()
  await family.add(who, role, details)
  return createDevice(server, family, who)
}

export const add = (device: Device, given: string, living = false): PersonId => {
  const created = createPerson({
    names: [personName({ given })],
    lifeStatus: living ? 'living' : 'deceased',
    createdBy: newId('account'),
    createdAt: '2026-11-29T10:00:00Z',
  })
  device.edit((s) => addPerson(s, created))
  return created.id
}

export const setClan = (device: Device, id: PersonId, clan: string): void =>
  device.edit((s) => editPerson(s, id, { facts: { clan } }))

export const born = (device: Device, id: PersonId, year: number): void =>
  device.edit((s) => setLifeMoment(s, id, 'birth', { date: exactDate(year) }, randomIds))

export const names = (state: TreeState): string[] =>
  Object.values(state.persons)
    .map((p) => Object.values(p.names)[0]!.parts[0]!.value)
    .sort()

export { sync }

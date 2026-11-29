import { editPerson, removeRecord, type PersonId } from '@tawi/domain'
import fc from 'fast-check'
import { expect, test } from 'vitest'
import { type Device } from '../src/testing'
import { add, born, join, ready, setClan, setUp, sync } from './engine-helpers'

ready()

type Op =
  | { type: 'add'; device: number; living: boolean }
  | { type: 'clan' | 'born' | 'remove' | 'die'; device: number; person: number }
  | { type: 'flush' | 'disconnect' | 'connect'; device: number }
  | { type: 'deliver'; choose: number }
  | { type: 'rotate' }

const device = fc.nat(2)
const op: fc.Arbitrary<Op> = fc.oneof(
  {
    weight: 5,
    arbitrary: fc.record({ type: fc.constant('add' as const), device, living: fc.boolean() }),
  },
  {
    weight: 3,
    arbitrary: fc.record({
      type: fc.constantFrom('clan' as const, 'born' as const, 'remove' as const, 'die' as const),
      device,
      person: fc.nat(20),
    }),
  },
  {
    weight: 4,
    arbitrary: fc.record({
      type: fc.constantFrom(
        'flush' as const,
        'flush' as const,
        'disconnect' as const,
        'connect' as const,
      ),
      device,
    }),
  },
  {
    weight: 8,
    arbitrary: fc.record({ type: fc.constant('deliver' as const), choose: fc.nat(10) }),
  },
  { weight: 1, arbitrary: fc.record({ type: fc.constant('rotate' as const) }) },
)

const somePerson = (on: Device, nth: number): PersonId | undefined => {
  const ids = Object.values(on.state().persons)
    .filter((p) => !p.removed)
    .map((p) => p.id)
  return ids[nth % Math.max(ids.length, 1)]
}

const act = (on: Device, step: Exclude<Op, { type: 'deliver' | 'rotate' }>): void => {
  if (step.type === 'add') {
    add(on, `P${Object.keys(on.state().persons).length}`, step.living)
    return
  }
  if (!('person' in step)) return
  const id = somePerson(on, step.person)
  if (!id) return
  if (step.type === 'clan') setClan(on, id, `Clan ${step.person}`)
  else if (step.type === 'born') born(on, id, 1900 + step.person)
  else if (step.type === 'die') on.edit((s) => editPerson(s, id, { lifeStatus: 'deceased' }))
  else on.edit((s) => removeRecord(s, 'person', id, { by: on.who.accountId as never, at: 'now' }))
}

const run = async (ops: readonly Op[]): Promise<void> => {
  const world = await setUp()
  const { server, owner } = world
  const devices = [owner, await join(world, 'editor'), await join(world, 'owner')]
  for (const one of devices) await one.connect()
  for (const step of ops) {
    if (step.type === 'deliver') {
      await server.step(step.choose)
      continue
    }
    if (step.type === 'rotate') {
      // The owner catches up first, then replaces the keys while the others carry on.
      await owner.connect()
      await server.settle()
      if (owner.replica.rotationInputs().complete) {
        expect(await world.family.rotate([], owner)).toBeUndefined()
      }
      continue
    }
    const on = devices[step.device]!
    if (step.type === 'flush') await on.flush()
    else if (step.type === 'disconnect') on.disconnect()
    else if (step.type === 'connect') await on.connect()
    else {
      try {
        act(on, step)
      } catch (error) {
        // Two phones adding a birth leaves two, which the commands then refuse to edit.
        if (!String(error).includes('duplicate-life-event')) throw error
      }
    }
  }
  // Quiet: everyone online, everything sent and delivered.
  await sync(server, ...devices)
  await sync(server, ...devices)

  const [first, ...others] = devices
  const expected = first!.state()
  for (const one of devices) {
    expect(one.replica.outbox()).toEqual([])
    expect(one.replica.held()).toEqual([])
    expect(one.replica.quarantine()).toEqual([])
    expect(one.replica.warnings()).toEqual([])
    expect(one.replica.docs.main.store.pendingStructs).toBeNull()
  }
  for (const one of others) expect(one.state()).toEqual(expected)
}

test('property: three devices converge whatever the order of edits, sends and deliveries', async () => {
  await fc.assert(
    fc.asyncProperty(fc.array(op, { minLength: 40, maxLength: 150, size: 'max' }), run),
    { numRuns: 60 },
  )
}, 60_000)

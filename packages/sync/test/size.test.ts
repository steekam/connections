import {
  editPerson,
  editUnion,
  exactDate,
  seededIds,
  setLifeMoment,
  type CommandResult,
} from '@tawi/domain'
import { syntheticTree } from '@tawi/domain/fixtures'
import { Result } from 'effect'
import { expect, test } from 'vitest'
import * as Y from 'yjs'
import { readTree, writeTreeChange } from '../src/index'
import { createDevice } from '../src/testing'
import { ready, setUp, sync } from './engine-helpers'

ready()

const gzipped = async (bytes: Uint8Array): Promise<number> => {
  const stream = new Blob([new Uint8Array(bytes)])
    .stream()
    .pipeThrough(new CompressionStream('gzip'))
  return (await new Response(stream).arrayBuffer()).byteLength
}

const timed = async <T>(task: () => T | Promise<T>): Promise<[T, number]> => {
  const start = performance.now()
  const result = await task()
  return [result, Math.round(performance.now() - start)]
}

// The numbers are printed for the record; the limits only catch a change of layout or protocol.
test('5,000 people: document size, one-field updates and a new phone’s load time', async () => {
  const world = await setUp()
  const { server, family, owner } = world
  await sync(server, owner)
  const { state } = syntheticTree()

  const [, write] = await timed(() => {
    const before = readTree(owner.replica.docs).state
    const next = { ...state, meta: { ...state.meta, title: 'Synthetic' } }
    expect(Result.isSuccess(writeTreeChange(owner.replica.docs, before, next))).toBe(true)
  })
  const [, publish] = await timed(async () => {
    await owner.flush()
    await server.settle()
  })
  const published = server.envelopes.map((e) => e.envelope.length)
  const report: Record<string, unknown> = {
    writeMs: write,
    sealAndSendMs: publish,
    envelopes: published.length,
    largestEnvelope: Math.max(...published),
    sentBytes: published.reduce((a, b) => a + b),
  }

  const { main, details } = owner.replica.docs
  const states = [Y.encodeStateAsUpdate(main), Y.encodeStateAsUpdate(details!)]
  report['mainBytes'] = states[0]!.length
  report['detailsBytes'] = states[1]!.length
  report['gzippedBytes'] = (await Promise.all(states.map(gzipped))).reduce((a, b) => a + b)
  const [, load] = await timed(() => {
    const copy = new Y.Doc()
    const other = new Y.Doc()
    Y.applyUpdate(copy, states[0]!)
    Y.applyUpdate(other, states[1]!)
    return { main: copy, details: other }
  })
  const [, read] = await timed(() => readTree(owner.replica.docs))
  report['applyStoredMs'] = load
  report['readTreeMs'] = read

  const fresh = await createDevice(server, family, family.owner)
  const [, catchUp] = await timed(() => sync(server, fresh))
  report['newPhoneCatchUpMs'] = catchUp
  expect(fresh.replica.quarantine()).toEqual([])
  expect(Object.keys(fresh.state().persons)).toHaveLength(5000)

  const people = Object.values(state.persons)
  const dead = people.find((p) => p.lifeStatus === 'deceased')!.id
  const living = people.find((p) => p.lifeStatus === 'living')!.id
  const edits: [string, (s: ReturnType<typeof owner.state>) => CommandResult][] = [
    ['a fact', (s) => editPerson(s, dead, { facts: { clan: 'Kakello' } })],
    ['sex', (s) => editPerson(s, dead, { sex: 'unknown' })],
    [
      'a living person’s birth date',
      (s) => setLifeMoment(s, living, 'birth', { date: exactDate(1990, 2, 3) }, seededIds(1)),
    ],
    [
      'a union’s status',
      (s) => editUnion(s, Object.values(s.unions)[3]!.id, { status: 'divorced' }),
    ],
  ]
  for (const [label, step] of edits) {
    const before = server.envelopes.length
    const updates: number[] = []
    const record = (update: Uint8Array) => updates.push(update.length)
    main.on('update', record)
    details!.on('update', record)
    const current = owner.state()
    const result = step(current)
    if (Result.isFailure(result)) throw new Error(label)
    const [, ms] = await timed(() => writeTreeChange(owner.replica.docs, current, result.success))
    main.off('update', record)
    details!.off('update', record)
    await owner.flush()
    await server.settle()
    const [envelope, ...more] = server.envelopes.slice(before)
    expect(more).toEqual([])
    report[label] = { updateBytes: updates, envelopeBytes: envelope!.envelope.length, writeMs: ms }
    expect(Math.max(...updates)).toBeLessThan(200)
    // The smallest padding bucket, with header, tag and signature.
    expect(envelope!.envelope.length).toBeLessThan(750)
  }
  console.log(JSON.stringify(report, null, 1))

  expect(states[0]!.length + states[1]!.length).toBeLessThan(3_800_000)
  expect(Math.max(...published)).toBeLessThan(1_000_000)
}, 60_000)

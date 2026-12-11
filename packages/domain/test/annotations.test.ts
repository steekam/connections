import { describe, expect, test } from 'vitest'
import {
  aboutDate,
  addMediaRef,
  addNote,
  addPartner,
  addPerson,
  addPlace,
  addSource,
  createUnion,
  editNote,
  editPlace,
  editSource,
  editPerson,
  personDetails,
  removeMediaRef,
  removeNote,
  removePlace,
  removePortrait,
  removeRecord,
  removeSource,
  restoreRecord,
  setLifeMoment,
  setPortrait,
  type Note,
  type Place,
  type Source,
  type TreeState,
} from '../src/index'
import { at, by, codes, ids, person, tomb, tree, unwrap } from './helpers'

const place = (name: string): Place => ({ id: ids.next('place'), name, altNames: [] })
const kamau = person('Kamau')
const base = (): TreeState => unwrap(addPerson(tree(), kamau))
const note = (body: string): Note => ({
  id: ids.next('note'),
  about: { kind: 'person', id: kamau.id },
  author: by,
  createdAt: at,
  body,
})

describe('places', () => {
  test('added, renamed and removed', () => {
    const p = place('Gatundu')
    let state = unwrap(addPlace(tree(), p))
    expect(codes(addPlace(state, p))).toEqual(['duplicate-id'])
    state = unwrap(editPlace(state, p.id, { name: 'Gatundu North', kind: 'village' }))
    expect(state.places[p.id]).toMatchObject({ name: 'Gatundu North', kind: 'village' })
    expect(unwrap(removePlace(state, p.id)).places).toEqual({})
  })

  test('a blank name and a place inside itself are refused', () => {
    const outer = place('Kiambu')
    const inner = { ...place('Gatundu'), parentPlaceId: outer.id }
    let state = unwrap(addPlace(unwrap(addPlace(tree(), outer)), inner))
    expect(codes(addPlace(state, place('  ')))).toEqual(['blank-text'])
    expect(codes(editPlace(state, outer.id, { parentPlaceId: inner.id }))).toEqual(['place-cycle'])
    expect(codes(removePlace(state, outer.id))).toEqual(['record-in-use'])
  })

  test('a place in use cannot be removed', () => {
    const state = unwrap(setLifeMoment(base(), kamau.id, 'birth', { placeName: 'Kisumu' }, ids))
    const used = Object.values(state.places)[0]!
    expect(codes(removePlace(state, used.id))).toEqual(['record-in-use'])
  })
})

describe('life moments', () => {
  test('a date and a place are set, changed and cleared on one event', () => {
    let state = unwrap(
      setLifeMoment(base(), kamau.id, 'birth', { date: aboutDate(1940), placeName: 'Kisumu' }, ids),
    )
    expect(personDetails(state, kamau.id).birth).toMatchObject({
      date: aboutDate(1940),
      place: { name: 'Kisumu' },
    })
    state = unwrap(setLifeMoment(state, kamau.id, 'birth', { placeName: ' kisumu ' }, ids))
    expect(Object.keys(state.places)).toHaveLength(1)
    state = unwrap(setLifeMoment(state, kamau.id, 'birth', { date: null }, ids))
    expect(Object.keys(state.persons[kamau.id]!.events)).toHaveLength(1)
    state = unwrap(setLifeMoment(state, kamau.id, 'birth', { placeName: null }, ids))
    expect(state.persons[kamau.id]!.events).toEqual({})
  })

  test('setting nothing changes nothing', () => {
    const state = base()
    expect(unwrap(setLifeMoment(state, kamau.id, 'death', {}, ids))).toBe(state)
  })
})

describe('notes, sources and media', () => {
  test('a note is added, edited and removed', () => {
    const n = note('Moved to Nairobi in 2016')
    let state = unwrap(addNote(base(), n))
    state = unwrap(editNote(state, n.id, 'Moved to Nakuru'))
    expect(personDetails(state, kamau.id).notes.map((x) => x.body)).toEqual(['Moved to Nakuru'])
    expect(codes(editNote(state, n.id, ' '))).toEqual(['blank-text'])
    expect(unwrap(removeNote(state, n.id)).notes).toEqual({})
    expect(codes(addNote(tree(), note('x')))).toEqual(['unknown-record'])
  })

  test('a cited source cannot be removed', () => {
    const source: Source = {
      id: ids.next('source'),
      title: 'Told by grandmother Njeri',
      kind: 'oral',
      mediaIds: [],
    }
    let state = unwrap(addSource(base(), source))
    state = unwrap(editSource(state, source.id, { author: 'Njeri' }))
    const cited = unwrap(
      editPerson(state, kamau.id, { citations: [{ sourceId: source.id, quality: 'hearsay' }] }),
    )
    expect(codes(removeSource(cited, source.id))).toEqual(['record-in-use'])
    expect(unwrap(removeSource(state, source.id)).sources).toEqual({})
  })

  test('a media reference is added and removed', () => {
    const mediaId = ids.next('media')
    const state = unwrap(addMediaRef(base(), kamau.id, { mediaId, role: 'portrait' }))
    expect(state.persons[kamau.id]!.mediaRefs[mediaId]!.role).toBe('portrait')
    expect(unwrap(removeMediaRef(state, kamau.id, mediaId)).persons[kamau.id]!.mediaRefs).toEqual(
      {},
    )
  })
})

describe('bringing back what was removed', () => {
  test('a person returns with the partnerships that left with them', () => {
    const wife = person('Wambui')
    const union = createUnion(kamau.id, wife.id, { id: ids.next('union') })
    const state = unwrap(addPartner(base(), wife, union))
    const removed = unwrap(removeRecord(state, 'person', wife.id, tomb))
    expect(removed.unions[union.id]!.removed).toEqual(tomb)
    expect(unwrap(restoreRecord(removed, 'person', wife.id))).toEqual(state)
    expect(codes(restoreRecord(state, 'person', wife.id))).toEqual(['unknown-record'])
  })
})

describe('a photo of a person', () => {
  const photo = () => ({
    id: ids.next('media'),
    blobId: 'file',
    blobKey: new Uint8Array([1]),
    blobHash: new Uint8Array([2]),
    mime: 'image/jpeg',
    byteLength: 1,
    people: {},
  })

  test('a new one takes the place of the old, and removing it leaves nothing', () => {
    const [first, second] = [photo(), photo()]
    const document = { mediaId: ids.next('media'), role: 'document' as const }
    let state = unwrap(addMediaRef(base(), kamau.id, document))
    state = unwrap(setPortrait(state, kamau.id, first))
    state = unwrap(setPortrait(state, kamau.id, second))
    expect(Object.keys(state.media)).toEqual([second.id])
    expect(Object.keys(state.persons[kamau.id]!.mediaRefs)).toEqual([document.mediaId, second.id])
    state = unwrap(removePortrait(state, kamau.id))
    expect(state.media).toEqual({})
    expect(state.persons[kamau.id]!.mediaRefs).toEqual({ [document.mediaId]: document })
  })

  test('both photos go when two phones each added one', () => {
    let state = unwrap(setPortrait(base(), kamau.id, photo()))
    const other = photo()
    state = unwrap(
      addMediaRef({ ...state, media: { ...state.media, [other.id]: other } }, kamau.id, {
        mediaId: other.id,
        role: 'portrait',
      }),
    )
    expect(Object.keys(state.media)).toHaveLength(2)
    state = unwrap(removePortrait(state, kamau.id))
    expect(state.media).toEqual({})
    expect(state.persons[kamau.id]!.mediaRefs).toEqual({})
  })

  test('its record stays while someone else has the same photo', () => {
    const wanjiru = person('Wanjiru')
    const shared = photo()
    let state = unwrap(addPerson(base(), wanjiru))
    state = unwrap(setPortrait(state, kamau.id, shared))
    state = unwrap(addMediaRef(state, wanjiru.id, { mediaId: shared.id, role: 'portrait' }))
    state = unwrap(removePortrait(state, kamau.id))
    expect(Object.keys(state.media)).toEqual([shared.id])
  })
})

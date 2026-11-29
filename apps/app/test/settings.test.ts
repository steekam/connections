import { expect, test } from 'vitest'
import { defaultSettings, parseSettings } from '../src/state/settings'

test('missing or broken settings fall back to the defaults', () => {
  expect(parseSettings(null)).toEqual(defaultSettings)
  expect(parseSettings('{not json')).toEqual(defaultSettings)
})

test('only known values are kept', () => {
  expect(parseSettings('{"textSize":"huge","theme":"neon","simpleMode":"yes"}')).toEqual(
    defaultSettings,
  )
  expect(parseSettings('{"textSize":"biggest","theme":"dark","reducedMotion":true}')).toEqual({
    ...defaultSettings,
    textSize: 'biggest',
    theme: 'dark',
    reducedMotion: true,
  })
})

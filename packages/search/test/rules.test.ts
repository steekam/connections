/** Every example in README.md, so the documented rules cannot drift from the code. */
import { describe, expect, it } from 'vitest'
import { aliasIds, consonantKey, metaphoneKeys, normaliseName, variantKey } from '../src'
import { nameTerms } from '../src/normalise'

describe('folding', () => {
  it.each([
    ['Ndũta', 'nduta'],
    ['Ọmọlará', 'omolara'],
    ['Nguyễn', 'nguyen'],
    ['Ɗanjuma Ƙaura Ɓello Ƴaro', 'danjuma kaura bello yaro'],
    ['Ɔsɛi Aƒedzi Ŋutsu', 'osei afedzi ngutsu'],
    ['Søren Łukasz Straße Ægir Đỗ', 'soren lukasz strasse aegir do'],
    ["Ng'ang'a", 'nganga'],
    ['Ng’ang’a', 'nganga'],
    ["O'Brien N'Dour", 'obrien ndour'],
    ['Jean-Pierre', 'jean pierre'],
    ['  KAMAU,  wa. Njoroge ', 'kamau wa njoroge'],
    ['İlhan', 'ilhan'],
    ['مُحَمَّد', 'محمد'],
    ['が', 'が'],
    ['की', 'की'],
  ])('%s → %s', (input, expected) => {
    expect(normaliseName(input)).toBe(expected)
  })
})

describe('joined forms', () => {
  it.each([
    [['Jean-Pierre'], 'jeanpierre'],
    [['wa Njoroge'], 'wanjoroge'],
    [['van der', 'Merwe'], 'vandermerwe'],
    [['Abdul', 'Rahman'], 'abdulrahman'],
    [['Ole', 'Ntimama'], 'olentimama'],
  ])('%j also gives %s', (parts, joined) => {
    expect(nameTerms(parts)).toContain(joined)
  })
})

describe('spelling-variant key', () => {
  it.each<[rule: string, a: string, b: string]>([
    ['dj is j', 'djibril', 'jibril'],
    ['ou is u', 'mamadou', 'mamadu'],
    ['ou is u', 'ouattara', 'wattara'],
    ['ck and q are k', 'macky', 'maki'],
    ['x is ks', 'alexander', 'aleksander'],
    ['ch, sh, tch, c are s', 'muchai', 'mucai'],
    ['ch, sh, tch, c are s', 'muchai', 'mushai'],
    ['ch, sh, tch, c are s', 'folashade', 'folasade'],
    ['ph is f', 'stephano', 'stefano'],
    ['h after b, d, g, k, t is silent', 'dhiambo', 'diambo'],
    ['h after b, d, g, k, t is silent', 'gathoni', 'gatoni'],
    ['w is u', 'wanjiru', 'uanjiru'],
    ['w is u', 'mwende', 'muende'],
    ['y is i', 'nyambura', 'niambura'],
    ['y is i', 'akiny', 'akinyi'],
    ['l is r', 'balasa', 'barasa'],
    ['doubled letters', 'aadan', 'adan'],
    ['doubled letters', 'mohammed', 'mohamed'],
    ['leading mu before a vowel is m', 'mwangi', 'mangi'],
    ['final h is silent', 'fatumah', 'fatuma'],
    ['final o is u', 'wanjiro', 'wanjiru'],
    ['final o is u', 'kamao', 'kamau'],
  ])('%s: %s = %s', (_rule, a, b) => {
    expect(variantKey(a)).toBe(variantKey(b))
  })

  it.each([
    ['wanjiru', 'wanjiku'],
    ['kamau', 'kimani'],
    ['njeri', 'njoki'],
    ['mutua', 'mutuku'],
  ])('keeps %s and %s apart', (a, b) => {
    expect(variantKey(a)).not.toBe(variantKey(b))
  })
})

describe('loose keys', () => {
  it('compares consonants: ocheing and ochieng', () => {
    expect(consonantKey('ocheing')).toBe(consonantKey('ochieng'))
    expect(consonantKey('wanjeri')).toBe(consonantKey('wanjiru'))
  })

  it('has no consonant key when under three letters remain', () => {
    expect(consonantKey('kamau')).toBeUndefined()
  })

  it('uses Double Metaphone codes of three letters or more', () => {
    expect(metaphoneKeys('schmidt').some((code) => metaphoneKeys('smith').includes(code))).toBe(
      true,
    )
    expect(metaphoneKeys('lee')).toEqual([])
    expect(metaphoneKeys('አበበ')).toEqual([])
  })
})

describe('alias clusters', () => {
  const shared = (a: string, b: string) => aliasIds(a).some((id) => aliasIds(b).includes(id))

  it.each([
    ['john', 'yohana'],
    ['mary', 'mariamu'],
    ['muhammad', 'mamadou'],
    ['fatima', 'faduma'],
    ['kwasi', 'kwesi'],
    ['wanjiru', 'shiru'],
    ['zhang', 'cheung'],
    ['li', 'lee'],
  ])('%s and %s are one name', (a, b) => {
    expect(shared(a, b)).toBe(true)
  })

  it.each([
    ['margaret', 'magdalene'],
    ['wanjiru', 'wanjiku'],
    ['john', 'joseph'],
  ])('%s and %s are different names', (a, b) => {
    expect(shared(a, b)).toBe(false)
  })
})

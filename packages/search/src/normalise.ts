/** Folding and tokenising. The rules are documented, with examples, in ../README.md. */

// Accents on Latin and Greek letters, Arabic harakat and Hebrew points. Marks in other scripts
// (Devanagari vowel signs, Japanese dakuten) change the letter, so they stay.
const OPTIONAL_MARKS = /(?<=[\p{Script=Latin}\p{Script=Greek}]\p{M}*)\p{M}|[֑-ׇً-ٰٟ]/gu

const APOSTROPHES = /['`´ʹʻʼʾʿˈ‘’‛′ꞌ]/g

/** Letters that NFKD does not split into a base letter and an accent. */
const LETTERS: Record<string, string> = {
  æ: 'ae',
  œ: 'oe',
  ß: 'ss',
  ø: 'o',
  đ: 'd',
  ð: 'd',
  þ: 'th',
  ł: 'l',
  ħ: 'h',
  ı: 'i',
  ŋ: 'ng',
  ɓ: 'b',
  ɗ: 'd',
  ɖ: 'd',
  ƙ: 'k',
  ƴ: 'y',
  ɣ: 'g',
  ƒ: 'f',
  ʋ: 'v',
  ɲ: 'ny',
  ɛ: 'e',
  ǝ: 'e',
  ə: 'e',
  ɔ: 'o',
  ɨ: 'i',
  ʉ: 'u',
}

const SPECIAL = new RegExp(`[${Object.keys(LETTERS).join('')}]`, 'g')

const fold = (text: string): string =>
  text
    .normalize('NFKD')
    .replace(OPTIONAL_MARKS, '')
    .toLowerCase()
    .replace(APOSTROPHES, '')
    .replace(SPECIAL, (letter) => LETTERS[letter] ?? letter)
    .normalize('NFC')

/** The folded words of a text: "Ng'ang'a wa Ndũta" gives ['nganga', 'wa', 'nduta']. */
export const nameWords = (text: string): string[] =>
  fold(text)
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter((word) => word !== '')

/** One folded string per name, for comparing: "Ọmọlará" gives "omolara". */
export const normaliseName = (text: string): string => nameWords(text).join(' ')

/** Words that may be written apart or joined to the next word: "wa Njoroge" / "Wanjoroge". */
export const JOINING_WORDS: ReadonlySet<string> = new Set(
  'wa o ole arap mac mc van von der den de del da di la le el al abd abdul abdel'.split(' '),
)

/**
 * Words people type around a name. A person does not have to match them: they only raise the
 * rank of people who do. A query made only of these words treats them as ordinary words, so
 * someone really called Ben or Le is still found.
 */
export const OPTIONAL_WORDS: ReadonlySet<string> = new Set(
  // particles and patronymic links
  (
    'wa bin binti bint ibn ben bat van von der den de da di del la le al el mac mc o ole arap ' +
    // phrases such as "daughter of Kamau", "born 1940"
    'born nee in of the son daughter child wife husband mother father ' +
    // titles and forms of address
    'mzee mama baba bibi babu shosh guka cucu mwalimu chief dr mr mrs ms rev pastor fr ' +
    'hajj haji hajji alhaji alhaja hajia'
  ).split(' '),
)

/**
 * The word at `i` joined to the joining words just before it: for ['van', 'der', 'merwe'] and
 * i = 2 this gives ['dermerwe', 'vandermerwe'].
 */
export const joinedForms = (words: readonly string[], i: number): string[] => {
  const forms: string[] = []
  let joined = words[i] as string
  for (let j = i - 1; j >= 0 && JOINING_WORDS.has(words[j] as string); j--) {
    joined = (words[j] as string) + joined
    forms.push(joined)
  }
  return forms
}

/**
 * The terms to index for one name, given the text of its parts in order: every word, plus the
 * joined form of hyphenated words ("Jean-Pierre" → jeanpierre) and of joining words and the
 * word they introduce ("wa Njoroge" → wanjoroge).
 */
export const nameTerms = (parts: readonly string[]): string[] => {
  const words: string[] = []
  const joined: string[] = []
  for (const chunk of parts.flatMap((part) => part.split(/\s+/))) {
    const split = nameWords(chunk)
    words.push(...split)
    if (split.length > 1) joined.push(split.join(''))
  }
  return [...words, ...joined, ...words.flatMap((_, i) => joinedForms(words, i))]
}

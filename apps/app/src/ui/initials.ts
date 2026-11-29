const letters = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const first = (word: string): string =>
  letters.segment(word)[Symbol.iterator]().next().value!.segment

/**
 * Two letters for a name. A single name gives its first two letters ("Wanjiku" → "WA");
 * joining words such as "wa" and "ole" are skipped ("Kamau wa Njoroge" → "KN").
 */
export const initials = (name: string): string => {
  const words = name.trim().split(/\s+/).filter(Boolean)
  const main = words.filter((word) => !/^(wa|ole|bin|binti|arap)$/i.test(word))
  const [a, b] = main.length > 0 ? main : words
  if (!a) return '?'
  if (b) return (first(a) + first(b)).toLocaleUpperCase()
  return [...letters.segment(a)]
    .slice(0, 2)
    .map((part) => part.segment)
    .join('')
    .toLocaleUpperCase()
}

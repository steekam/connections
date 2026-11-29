import { englishNamer } from './english'
import type { KinshipNamer, KinTermKey } from './namer'

/**
 * Words for each concept, to be filled in WITH native speakers. Do not machine-translate:
 * both systems are classificatory (the word can depend on the side of the family, the sex of
 * the speaker and of the people in between, and relative age), so a finished namer will be a
 * function over NamingContext like the English one, not just this table.
 */
export type TermDraft = Record<KinTermKey, string | null>

const UNTRANSLATED: TermDraft = {
  self: null,
  partner: null,
  parent: null,
  grandparent: null,
  child: null,
  grandchild: null,
  sibling: null,
  'parents-sibling': null,
  'siblings-child': null,
  cousin: null,
  'co-spouse': null,
  'co-parent': null,
  'step-parent': null,
  'step-child': null,
  'step-sibling': null,
  'foster-parent': null,
  'foster-child': null,
  'foster-sibling': null,
  guardian: null,
  ward: null,
  'parent-in-law': null,
  'child-in-law': null,
  'sibling-in-law': null,
  'relatives-partner': null,
  'partners-relative': null,
  connected: null,
}

// TODO(sw, native speaker): fill in and write swahiliNamer.
export const SWAHILI_TERMS: TermDraft = { ...UNTRANSLATED }

// TODO(ki, native speaker): fill in and write kikuyuNamer.
export const KIKUYU_TERMS: TermDraft = { ...UNTRANSLATED }

/** Finished namers by BCP 47 language code. */
const NAMERS: Partial<Record<string, KinshipNamer>> = { en: englishNamer }

/** The namer for a language, or English while that language has none. */
export const namerFor = (locale: string): KinshipNamer =>
  NAMERS[locale.split('-')[0]?.toLowerCase() ?? ''] ?? englishNamer

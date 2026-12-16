import { createSignal } from 'solid-js'

export type TextSize = 'base' | 'bigger' | 'biggest'
export type Theme = 'system' | 'light' | 'dark'

export type Settings = {
  textSize: TextSize
  theme: Theme
  reducedMotion: boolean
  /**
   * The elder's profile: Atkinson Hyperlegible Next at 20px, 56px targets, words under icons, the
   * chooser page for adding a relative, a search field and "How are we related?" on Home, and Family as a list.
   */
  simpleMode: boolean
}

// Device preferences only, never family data. public/boot.js reads the same key.
export const SETTINGS_KEY = 'tawi.settings'

export const defaultSettings: Settings = {
  textSize: 'base',
  theme: 'system',
  reducedMotion: false,
  simpleMode: false,
}

export const parseSettings = (raw: string | null): Settings => {
  if (!raw) return defaultSettings
  try {
    const saved = JSON.parse(raw) as Partial<Settings>
    return {
      textSize:
        saved.textSize === 'bigger' || saved.textSize === 'biggest' ? saved.textSize : 'base',
      theme: saved.theme === 'light' || saved.theme === 'dark' ? saved.theme : 'system',
      reducedMotion: saved.reducedMotion === true,
      simpleMode: saved.simpleMode === true,
    }
  } catch {
    return defaultSettings
  }
}

const read = (): Settings => {
  try {
    return parseSettings(globalThis.localStorage?.getItem(SETTINGS_KEY) ?? null)
  } catch {
    return defaultSettings
  }
}

const apply = ({ textSize, theme, reducedMotion, simpleMode }: Settings): void => {
  const root = globalThis.document?.documentElement
  if (!root) return
  const set = (name: string, value: string | null) =>
    value === null ? root.removeAttribute(name) : root.setAttribute(name, value)
  set('data-text', textSize === 'base' ? null : textSize)
  set('data-theme', theme === 'system' ? null : theme)
  set('data-motion', reducedMotion ? 'reduced' : null)
  set('data-simple', simpleMode ? '' : null)
}

let current = read()
const [settings, setSettings] = createSignal(current)

export { settings }

export const updateSettings = (patch: Partial<Settings>): void => {
  current = { ...current, ...patch }
  setSettings(current)
  apply(current)
  try {
    globalThis.localStorage?.setItem(SETTINGS_KEY, JSON.stringify(current))
  } catch {
    // Private mode: the choice lasts until the app closes.
  }
}

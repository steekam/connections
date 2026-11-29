import { createSignal } from 'solid-js'

export const canReadAloud = (): boolean => 'speechSynthesis' in window

const [reading, setReading] = createSignal(false)
export { reading }

export const stopReading = (): void => {
  if (!canReadAloud()) return
  window.speechSynthesis.cancel()
  setReading(false)
}

/** Reads the current screen's words with the phone's own voice, on the phone. */
export const readScreen = (): void => {
  if (!canReadAloud()) return
  stopReading()
  const text = [...document.querySelectorAll<HTMLElement>('[data-read]')]
    .map((part) => part.innerText.trim())
    .filter(Boolean)
    .join('. ')
  const utterance = new SpeechSynthesisUtterance(text)
  utterance.rate = 0.9
  utterance.onend = utterance.onerror = () => setReading(false)
  setReading(true)
  window.speechSynthesis.speak(utterance)
}

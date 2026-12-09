/** One thing that takes a moment and may fail, said in plain words. */
import { createSignal } from 'solid-js'
import { refusal } from '../../account/api'

export const explainFailure = (error: unknown): string => {
  const tag = refusal(error)
  const name = (error as Error)?.name
  const code = (error as { code?: string })?.code
  if (tag === 'RateLimited') return 'Too many tries. Wait a while, then try again.'
  if (tag === 'Unauthorized') return 'That does not match. Check it and try again.'
  if (tag === 'Conflict')
    return 'That phone number or email already has an account. Sign in instead.'
  if (name === 'NotAllowedError' || name === 'AbortError') {
    return 'That was stopped. Try again when you are ready.'
  }
  if ((error as Error)?.message === 'passkey-cannot-unlock') {
    return 'This fingerprint or face cannot open your family here. Use your password or recovery page.'
  }
  if ((error as Error)?.message === 'other-account') {
    return 'That is for a different account. This phone keeps yours.'
  }
  if (code === 'expired') return 'That code is too old. Show a new one on the other phone.'
  if (code !== undefined) return 'That does not match. Check it and try again.'
  if (tag === undefined || tag.includes('Error')) {
    return 'Tawi could not finish. Check your internet and try again.'
  }
  return 'Tawi could not finish. Try again.'
}

export const useTask = (explain: (error: unknown) => string = explainFailure) => {
  const [busy, setBusy] = createSignal(false)
  const [problem, setProblem] = createSignal('')
  let running = false
  const run = async (work: () => Promise<unknown>): Promise<void> => {
    if (running) return
    running = true
    setBusy(true)
    setProblem('')
    try {
      await work()
    } catch (error) {
      console.warn(error)
      setProblem(explain(error))
    } finally {
      running = false
      setBusy(false)
    }
  }
  return { busy, problem, setProblem, run }
}

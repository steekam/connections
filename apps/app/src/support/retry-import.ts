const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/**
 * A screen is a separate script. On a weak or dropped connection its fetch can fail once and work
 * a moment later, so try again before giving up. Safari remembers a failed script until the page
 * reloads, so there only the "Try again" screen (a reload) recovers. Left unhandled, the first
 * failure shows a blank page.
 */
export const importTries = 2

export const retryImport = async <T>(load: () => Promise<T>, tries = importTries): Promise<T> => {
  for (let attempt = 1; ; attempt++) {
    try {
      return await load()
    } catch (error) {
      if (attempt >= tries) throw error
      await pause(700)
    }
  }
}

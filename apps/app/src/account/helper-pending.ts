/** A helper link opened before this phone had an account. Kept for the tab only. */
const KEY = 'tawi-helper-link'

export const pendingHelperLink = (): string | undefined => {
  try {
    return sessionStorage.getItem(KEY) ?? undefined
  } catch {
    return undefined
  }
}

export const keepHelperLink = (fragment: string | undefined): void => {
  try {
    if (fragment) sessionStorage.setItem(KEY, fragment)
    else sessionStorage.removeItem(KEY)
  } catch {
    // The link is opened again.
  }
}

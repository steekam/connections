import { useLocation, useNavigate } from '@solidjs/router'
import { createEffect } from 'solid-js'

let moves = 0
/** The path at each depth of the browser's history, as the router numbers it. */
const paths = new Map<number, string>()

/** Set between asking to leave a finished form and the next screen arriving. */
let leaving = false
export const isLeaving = (): boolean => leaving

const depth = (): number | undefined => (window.history.state as { _depth?: number } | null)?._depth

/** Call once, inside the router: counts in-app navigations. */
export const trackNavigation = (): void => {
  const location = useLocation()
  let first = true
  createEffect(
    () => location.pathname,
    (pathname) => {
      // The router writes the new history entry just after this runs: read its depth a moment later.
      setTimeout(() => {
        const at = depth()
        if (at !== undefined) paths.set(at, pathname)
      })
      if (!first) {
        moves += 1
      }
      first = false
      leaving = false
    },
  )
}

export const hasNavigated = (): boolean => moves > 0

/** Back always works: the previous screen, or the parent when this one was opened directly. */
export const useBack = () => {
  const navigate = useNavigate()
  return (parent: string): void => {
    if (hasNavigated()) window.history.back()
    else navigate(parent, { replace: true })
  }
}

/** Addresses of forms and choosers: places to pass over when a task is done. */
const TASK = /\/(add|add-relative|edit|relationship|links|note|first-person)(\/|$)/

/** After a task is done: goes back to where it was started from, or opens `fallback`. */
export const useReturn = () => {
  const navigate = useNavigate()
  return (fallback: string): void => {
    leaving = true
    const now = depth() ?? 0
    for (let at = now - 1; at >= 0; at -= 1) {
      const path = paths.get(at)
      if (path === undefined) break
      if (TASK.test(path)) continue
      window.history.go(at - now)
      return
    }
    navigate(fallback, { replace: true })
  }
}

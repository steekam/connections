import { useLocation, useNavigate } from '@solidjs/router'
import { createEffect } from 'solid-js'
import { stopReading } from '../state/read-aloud'

let moves = 0

/** Call once, inside the router: counts in-app navigations and stops reading aloud. */
export const trackNavigation = (): void => {
  const location = useLocation()
  createEffect(
    () => location.pathname,
    () => {
      moves += 1
      stopReading()
    },
    { defer: true },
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

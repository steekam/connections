import type { JSX } from '@solidjs/web'
import { Show, type ParentProps } from 'solid-js'
import { isLeaving } from '../shell/history'

/** The id the screen's primary button submits. */
export const FORM_ID = 'task-form'

/** One task on one form. Enter saves, and a refusal is said out loud where it is seen. */
export const TaskForm = (
  props: ParentProps<{ onSave: () => void; problem?: string; notice?: JSX.Element }>,
) => (
  <form
    class="task-form"
    id={FORM_ID}
    novalidate
    onSubmit={(event) => {
      event.preventDefault()
      // Going back takes a moment: a second tap on Save must not add the same thing twice.
      if (isLeaving()) return
      props.onSave()
      // Take the person to the first thing that needs fixing.
      requestAnimationFrame(() => {
        const wrong = event.target as HTMLFormElement
        wrong
          .querySelector<HTMLElement>('[aria-invalid="true"], [role="alert"]')
          ?.focus({ preventScroll: false })
      })
    }}
  >
    <Show when={props.problem}>
      <p class="problem" role="alert" tabindex="-1">
        {props.problem}
      </p>
    </Show>
    {props.notice}
    {props.children}
  </form>
)

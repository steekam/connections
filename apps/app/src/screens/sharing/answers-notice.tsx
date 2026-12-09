/** What Home says when relatives have answered "Ask for their side". */
import { createSignal, onSettled, Show } from 'solid-js'
import { waitingAnswers } from '../../sharing/forms'

const LOOK_MS = 15_000

const listed = new Intl.ListFormat('en-GB')

const AnswersNotice = () => {
  const [names, setNames] = createSignal<string[]>([])
  const look = async () => {
    try {
      setNames(await waitingAnswers())
    } catch (error) {
      // Offline, or signed out: asked again shortly.
      console.warn(error)
    }
  }
  onSettled(() => {
    void look()
    const timer = setInterval(look, LOOK_MS)
    return () => clearInterval(timer)
  })
  const title = () =>
    `${names().length === 1 ? '1 answer' : `${names().length} answers`} waiting from ${listed.format(new Set(names()))}`

  return (
    <Show when={names().length > 0}>
      <section class="notice" aria-label={title()}>
        <h2>{title()}</h2>
      </section>
    </Show>
  )
}

export default AnswersNotice

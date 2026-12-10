/** What Home says when relatives have answered "Ask for their side". */
import { createSignal, onSettled, Show } from 'solid-js'
import { lookForAnswers } from '../../sharing/watch-answers'
import { Button } from '../../ui/button'

const LOOK_MS = 15_000

const listed = new Intl.ListFormat('en-GB')

const AnswersNotice = () => {
  const [names, setNames] = createSignal<string[]>([])
  const [locked, setLocked] = createSignal(false)
  const look = async () => {
    try {
      const answers = await lookForAnswers()
      setNames([
        ...answers.waiting.map((view) => view.suggestion.evidence?.name ?? 'a relative'),
        ...answers.locked,
      ])
      setLocked(answers.locked.length > 0)
    } catch (error) {
      // The family is open in another tab, or sync has not started: asked again shortly.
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
        <Show
          when={!locked()}
          fallback={<p>To review, ask an owner to let you see family details.</p>}
        >
          <Button href="/family/suggestions">Review suggestions</Button>
        </Show>
      </section>
    </Show>
  )
}

export default AnswersNotice

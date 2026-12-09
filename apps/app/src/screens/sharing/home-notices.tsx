/** What Home says about the people sharing a family: who is waiting, and who may change it. */
import { createSignal, For, onSettled, Show } from 'solid-js'
import { newcomers } from '../../sharing/invites'
import { members } from '../../sharing/live'
import { Button } from '../../ui/button'

const LOOK_MS = 15_000

export const Waiting = () => {
  const [names, setNames] = createSignal<string[]>([])
  const look = async () => {
    try {
      setNames((await newcomers()).map((newcomer) => newcomer.invite.name))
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

  return (
    <For each={names()}>
      {(name) => (
        <section class="notice" aria-label={`${name} wants to join`}>
          <h2>{name} wants to join</h2>
          <p>Call them and check the numbers.</p>
          <Button href="/family/share">Check and let them in</Button>
        </section>
      )}
    </For>
  )
}

const together = (names: string[]) =>
  names.length < 3 ? names.join(' and ') : `${names[0]}, ${names[1]} and ${names.length - 2} others`

export const ViewOnly = () => {
  const viewing = () => members().some((member) => member.me && member.role === 'viewer')
  const writers = () =>
    members().flatMap((member) => (member.role !== 'viewer' && member.name ? [member.name] : []))
  return (
    <Show when={viewing()}>
      <p class="summary">You can look. {together(writers()) || 'The keepers'} can make changes.</p>
    </Show>
  )
}

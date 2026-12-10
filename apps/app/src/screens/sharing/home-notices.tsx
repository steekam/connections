/** What Home says about the people sharing a family: who is waiting, and who may change it. */
import { createSignal, For, onSettled, Show } from 'solid-js'
import { newcomers, othersNewcomers } from '../../sharing/invites'
import { members } from '../../sharing/live'
import { Button } from '../../ui/button'

const LOOK_MS = 15_000

/** Looks now, then every so often. */
const keepLooking = (look: () => Promise<void>) => {
  const again = () =>
    look().catch((error: unknown) => {
      // Offline, or signed out: asked again shortly.
      console.warn(error)
    })
  onSettled(() => {
    void again()
    const timer = setInterval(again, LOOK_MS)
    return () => clearInterval(timer)
  })
}

const Notice = (props: { title: string }) => (
  <section class="notice" aria-label={props.title}>
    <h2>{props.title}</h2>
    <p>Call them and check the numbers.</p>
    <Button href="/family/share">Check and let them in</Button>
  </section>
)

const WaitingOnMine = () => {
  const [titles, setTitles] = createSignal<string[]>([])
  keepLooking(async () => {
    setTitles((await newcomers()).map((newcomer) => `${newcomer.invite.name} wants to join`))
  })
  return <For each={titles()}>{(title) => <Notice title={title} />}</For>
}

const may = { owner: 'will be a keeper', editor: 'can add and change', viewer: 'can only look' }

const WaitingOnOthers = () => {
  const [titles, setTitles] = createSignal<string[]>([])
  keepLooking(async () => {
    const found = await othersNewcomers()
    setTitles(
      found.flatMap(({ invited }) =>
        invited ? [`${invited.name} wants to join: ${may[invited.role]}`] : [],
      ),
    )
  })
  return <For each={titles()}>{(title) => <Notice title={title} />}</For>
}

export const Waiting = () => {
  const owner = () => members().some((member) => member.me && member.role === 'owner')
  return (
    <>
      <WaitingOnMine />
      <Show when={owner()}>
        <WaitingOnOthers />
      </Show>
    </>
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

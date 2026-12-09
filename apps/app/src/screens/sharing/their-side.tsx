/**
 * An "Ask for their side" link, opened: no account. The relative says who the person married and
 * the children in each house, skipping what they like. The answer is sealed on this phone and
 * sent. The link stays in the address until the answer has gone, so that a reload does not lose it.
 */
import { init, parseFormLink, sealFormAnswer, type FormLink } from '@tawi/crypto'
import {
  ANCHOR_KEY,
  MAX_ANSWER_NAME,
  MAX_ANSWER_PEOPLE,
  type FormAnswer,
  type Sex,
} from '@tawi/domain'
import { createSignal, For, onSettled, Show } from 'solid-js'
import { api, refusal } from '../../account/api'
import { possessive } from '../../data/words'
import { Screen } from '../../shell/screen'
import { Button } from '../../ui/button'
import { ChoiceGroup } from '../../ui/choice-group'
import { TextField } from '../../ui/text-field'
import { Problem, Working } from '../account/parts'
import { useTask } from '../account/task'

const explain = (error: unknown): string => {
  const tag = refusal(error)
  if (tag === 'NotFound') return 'This link does not work any more. Ask for a new one.'
  if (tag === 'Conflict') return 'This link has had all the answers it can take. Ask for a new one.'
  if (tag === 'RateLimited') return 'Too many tries. Wait a while, then try again.'
  return 'Tawi could not send that. Check your internet and try again.'
}

/** One box for a name. */
const nameBox = () => {
  const [name, setName] = createSignal('')
  return { name, setName }
}
type NameBox = ReturnType<typeof nameBox>

const childList = () => {
  const [boxes, setBoxes] = createSignal<NameBox[]>([])
  return { boxes, add: () => setBoxes((before) => [...before, nameBox()]) }
}
type ChildList = ReturnType<typeof childList>

/** A wife or husband, and the children had with them. */
const house = () => ({ ...nameBox(), children: childList() })
type House = ReturnType<typeof house>

const Children = (props: { title: string; list: ChildList; full: boolean }) => (
  <section class="section" aria-label={props.title}>
    <h2>{props.title}</h2>
    <For each={props.list.boxes()}>
      {(box, index) => (
        <TextField label={`Child ${index() + 1}`} value={box.name()} onValueChange={box.setName} />
      )}
    </For>
    <Button variant="secondary" block type="button" disabled={props.full} onClick={props.list.add}>
      Add a child
    </Button>
  </section>
)

type Married = 'wives' | 'husband' | 'skip'

const Questions = (props: {
  firstName: string
  busy: boolean
  onSend: (answer: FormAnswer) => void
  onNoName: () => void
}) => {
  const [from, setFrom] = createSignal('')
  const [married, setMarried] = createSignal<Married>('skip')
  const [wives, setWives] = createSignal<House[]>([house()])
  const husband = house()
  const others = childList()

  const houses = () => (married() === 'wives' ? wives() : married() === 'husband' ? [husband] : [])
  const full = () =>
    houses().reduce(
      (count, each) => count + 1 + each.children.boxes().length,
      others.boxes().length,
    ) >= MAX_ANSWER_PEOPLE

  const spouseName = (spouse: House, index: number) =>
    spouse.name().trim() || (married() === 'husband' ? 'the husband' : `wife ${index + 1}`)

  const answer = (): FormAnswer => {
    const people: { key: string; name: string; sex?: Sex }[] = []
    /** An empty box adds nobody. */
    const add = (box: NameBox, sex?: Sex): string | undefined => {
      const name = box.name().trim().slice(0, MAX_ANSWER_NAME).trim()
      if (!name) return undefined
      const key = `p${people.length + 1}`
      people.push({ key, name, ...(sex ? { sex } : {}) })
      return key
    }
    const spouses = houses().map((each) => ({
      key: add(each, married() === 'husband' ? 'male' : 'female'),
      children: each.children,
    }))
    const named = spouses.flatMap(({ key }) => (key ? [key] : []))
    const unions = named.map((key, index) => ({
      partners: [ANCHOR_KEY, key] as const,
      ...(named.length > 1 ? { rank: index + 1 } : {}),
    }))
    const children = [...spouses, { key: undefined, children: others }].flatMap(
      ({ key, children: list }) =>
        list.boxes().flatMap((box) => {
          const child = add(box)
          return child ? [{ child, parents: key ? [ANCHOR_KEY, key] : [ANCHOR_KEY] }] : []
        }),
    )
    return { from: from().trim().slice(0, MAX_ANSWER_NAME), people, unions, children }
  }

  return (
    <form
      class="task-form their-side"
      novalidate
      onSubmit={(event: Event) => {
        event.preventDefault()
        if (from().trim()) props.onSend(answer())
        else props.onNoName()
      }}
    >
      <TextField label="Your name" value={from()} onValueChange={setFrom} />
      <p>Answer what you know. You can skip anything.</p>
      <ChoiceGroup
        legend={`Did ${props.firstName} marry?`}
        value={married()}
        onValueChange={setMarried}
        choices={[
          { value: 'wives', label: 'A wife, or wives' },
          { value: 'husband', label: 'A husband' },
          { value: 'skip', label: 'Skip this' },
        ]}
      />
      <Show when={married() === 'wives'}>
        <For each={wives()}>
          {(wife, index) => (
            <>
              <TextField
                label={`Wife ${index() + 1}`}
                hint={index() === 0 ? 'Start with the first wife.' : undefined}
                value={wife.name()}
                onValueChange={wife.setName}
              />
              <Children
                title={`Children of ${spouseName(wife, index())}`}
                list={wife.children}
                full={full()}
              />
            </>
          )}
        </For>
        <Button
          variant="secondary"
          block
          type="button"
          disabled={full()}
          onClick={() => setWives((before) => [...before, house()])}
        >
          Add another wife
        </Button>
      </Show>
      <Show when={married() === 'husband'}>
        <TextField label="Husband’s name" value={husband.name()} onValueChange={husband.setName} />
        <Children
          title={`Children of ${spouseName(husband, 0)}`}
          list={husband.children}
          full={full()}
        />
      </Show>
      <Children
        title={
          married() === 'skip'
            ? `${possessive(props.firstName)} children`
            : `Other children of ${props.firstName}`
        }
        list={others}
        full={full()}
      />
      <Show when={full()}>
        <p role="status">That is {MAX_ANSWER_PEOPLE} people, the most one answer can hold.</p>
      </Show>
      <Button block type="submit" disabled={props.busy}>
        Send
      </Button>
    </form>
  )
}

const TheirSide = () => {
  const fragment = window.location.hash.slice(1)
  const [link, setLink] = createSignal<FormLink>()
  const [broken, setBroken] = createSignal(!fragment)
  const [sent, setSent] = createSignal(false)
  const task = useTask(explain)

  onSettled(() => {
    if (!fragment) return
    void init().then(() => {
      try {
        setLink(parseFormLink(fragment))
      } catch (error) {
        console.warn(error)
        setBroken(true)
      }
    })
  })

  const send = (answer: FormAnswer) =>
    task.run(async () => {
      const opened = link()!
      const sealed = sealFormAnswer(opened, answer)
      await api((c) => c.forms.submit({ payload: { token: opened.token, sealed } }))
      setSent(true)
      // The link is a secret: keep it out of the browser's history.
      window.history.replaceState(window.history.state, '', '/f')
    })

  return (
    <Screen title="Tell us about your family" root>
      <Show when={broken()}>
        <p>Ask your relative to send the link again, then open it on this phone.</p>
      </Show>
      <Show when={link()}>
        {(opened) => (
          <Show
            when={!sent()}
            fallback={<p role="status">Sent. Only the relative who asked you can read it.</p>}
          >
            <p class="their-side">
              A relative is asking about {possessive(opened().firstName)} side of the family. You do
              not need an account.
            </p>
            <Questions
              firstName={opened().firstName}
              busy={task.busy()}
              onSend={(answer) => void send(answer)}
              onNoName={() => task.setProblem('Type your name first.')}
            />
          </Show>
        )}
      </Show>
      <Working busy={task.busy()} />
      <Problem text={task.problem()} />
    </Screen>
  )
}

export default TheirSide

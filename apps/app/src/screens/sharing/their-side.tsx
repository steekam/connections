/**
 * An "Ask for their side" link, opened: no account. The relative says who the person married, the
 * children in each house, the parents, brothers and sisters, skipping what they like, and checks
 * it. The answer is sealed on this phone and sent. The link stays in the address until the answer
 * has gone, and what is typed is kept in this tab until then, so that a reload loses neither.
 */
import { init, parseFormLink, sealFormAnswer, sealFormPhoto, type FormLink } from '@tawi/crypto'
import {
  ANCHOR_KEY,
  MAX_ANSWER_DATE,
  MAX_ANSWER_NAME,
  MAX_ANSWER_NOTE,
  MAX_ANSWER_PEOPLE,
  MAX_ANSWER_PHOTOS,
  type FormAnswer,
  type Sex,
} from '@tawi/domain'
import { createEffect, createSignal, For, onSettled, Show } from 'solid-js'
import { api, refusal } from '../../account/api'
import { PHOTOS } from '../../config'
import { possessive } from '../../data/words'
import { Screen } from '../../shell/screen'
import { Button } from '../../ui/button'
import { ChoiceGroup } from '../../ui/choice-group'
import { TextArea } from '../../ui/text-area'
import { TextField } from '../../ui/text-field'
import { Problem, Working } from '../account/parts'
import { useTask } from '../account/task'
import { IsThisRight } from './is-this-right'
import { PhotoField, photoTray, type PhotoToSend, type PhotoTray } from './their-photos'

const explain = (error: unknown): string => {
  const tag = refusal(error)
  if (tag === 'NotFound') return 'This link does not work any more. Ask for a new one.'
  if (tag === 'Conflict') return 'This link has had all the answers it can take. Ask for a new one.'
  if (tag === 'RateLimited') return 'Too many tries. Wait a while, then try again.'
  if (tag === 'PhotoSpaceFull') {
    return 'This link cannot take any more photos. Take the photos out, or ask for a new link.'
  }
  return 'Tawi could not send that. Check your internet and try again.'
}

const DEAD_LINKS: Record<string, string> = {
  NotFound: 'This link no longer works. Ask your relative for a new one.',
  Conflict: 'This link already has five answers waiting. Ask your relative to make a new one.',
}

/** Why the link takes no answer, if the server says so. */
const whyDead = async (token: Uint8Array): Promise<string | undefined> => {
  // The check is a courtesy: without an answer in time, the form shows and sending decides.
  const patience = new Promise<undefined>((resolve) => setTimeout(resolve, 5000))
  const checked = api((c) => c.forms.check({ payload: { token } })).then(
    () => undefined,
    (error: unknown) => {
      console.warn(error)
      return DEAD_LINKS[refusal(error) ?? '']
    },
  )
  return Promise.race([checked, patience])
}

type SavedPerson = { id?: string; name: string; born: string; died: string }
type SavedHouse = SavedPerson & { children: SavedPerson[] }
type Married = 'wives' | 'husband' | 'skip'

/** What the relative has typed and not yet sent. */
type Draft = {
  from: string
  married: Married
  wives: SavedHouse[]
  husband: SavedHouse
  others: SavedPerson[]
  knowsParents: 'yes' | 'skip'
  father: SavedPerson
  mother: SavedPerson
  mothersChildren: SavedPerson[]
  fathersWives: SavedHouse[]
  fathersChildren: SavedPerson[]
  note: string
}

const draftKey = (token: Uint8Array) => `tawi.their-side.${token.join('.')}`
const photosKey = (token: Uint8Array) => `${draftKey(token)}.photos`

// Storage can be blocked; the page then works, but a reload starts it afresh.
const readDraft = (token: Uint8Array): Draft | undefined => {
  try {
    const saved = sessionStorage.getItem(draftKey(token))
    return saved ? (JSON.parse(saved) as Draft) : undefined
  } catch (error) {
    console.warn(error)
    return undefined
  }
}

const writeDraft = (token: Uint8Array, draft: string) => {
  try {
    sessionStorage.setItem(draftKey(token), draft)
  } catch (error) {
    console.warn(error)
  }
}

const clearDraft = (token: Uint8Array) => {
  try {
    sessionStorage.removeItem(draftKey(token))
    sessionStorage.removeItem(photosKey(token))
  } catch (error) {
    console.warn(error)
  }
}

/** The boxes for one person: a name, and dates if the relative knows them. */
const personBox = (saved?: SavedPerson) => {
  const [name, setName] = createSignal(saved?.name ?? '')
  const [born, setBorn] = createSignal(saved?.born ?? '')
  const [died, setDied] = createSignal(saved?.died ?? '')
  /** Names the box its photo belongs to. */
  const id = saved?.id ?? crypto.randomUUID()
  return { id, name, setName, born, setBorn, died, setDied }
}
type PersonBox = ReturnType<typeof personBox>

const PersonFields = (props: {
  label: string
  hint?: string
  box: PersonBox
  photos: PhotoTray | undefined
}) => (
  <div class="task-form" role="group" aria-label={props.label}>
    <TextField
      label={props.label}
      hint={props.hint}
      value={props.box.name()}
      onValueChange={props.box.setName}
    />
    <TextField
      label="Born"
      autocomplete="off"
      value={props.box.born()}
      onValueChange={props.box.setBorn}
    />
    <TextField
      label="Died"
      autocomplete="off"
      value={props.box.died()}
      onValueChange={props.box.setDied}
    />
    <Show when={props.box.name().trim() ? props.photos : undefined}>
      {(tray) => <PhotoField tray={tray()} id={props.box.id} name={props.box.name().trim()} />}
    </Show>
  </div>
)

const savedPerson = (box: PersonBox): SavedPerson => ({
  id: box.id,
  name: box.name(),
  born: box.born(),
  died: box.died(),
})

const childList = (saved: SavedPerson[] = []) => {
  const [boxes, setBoxes] = createSignal<PersonBox[]>(saved.map((each) => personBox(each)))
  return { boxes, add: () => setBoxes((before) => [...before, personBox()]) }
}
type ChildList = ReturnType<typeof childList>

/** A wife or husband, and the children had with them. */
const house = (saved?: SavedHouse) => ({
  ...personBox(saved),
  children: childList(saved?.children),
})
type House = ReturnType<typeof house>

const savedHouse = (each: House): SavedHouse => ({
  ...savedPerson(each),
  children: each.children.boxes().map(savedPerson),
})

const Children = (props: {
  title: string
  list: ChildList
  full: boolean
  photos: PhotoTray | undefined
  /** These are the person's brothers and sisters, not their children. */
  siblings?: boolean
}) => (
  <section class="section" aria-label={props.title}>
    <h2>{props.title}</h2>
    <For each={props.list.boxes()}>
      {(box, index) => (
        <PersonFields
          label={`${props.siblings ? 'Brother or sister' : 'Child'} ${index() + 1}`}
          box={box}
          photos={props.photos}
        />
      )}
    </For>
    <Button variant="secondary" block type="button" disabled={props.full} onClick={props.list.add}>
      {props.siblings ? 'Add a brother or sister' : 'Add a child'}
    </Button>
  </section>
)

const Questions = (props: {
  token: Uint8Array
  firstName: string
  busy: boolean
  onSend: (answer: FormAnswer, photos: PhotoToSend[]) => void
  /** Says what stops the answer being checked; '' when nothing does. */
  onProblem: (problem: string) => void
}) => {
  const saved = readDraft(props.token)
  const photos = PHOTOS ? photoTray(photosKey(props.token)) : undefined
  const [from, setFrom] = createSignal(saved?.from ?? '')
  const [fromError, setFromError] = createSignal('')
  const [married, setMarried] = createSignal<Married>(saved?.married ?? 'skip')
  const [wives, setWives] = createSignal<House[]>(
    saved ? saved.wives.map((each) => house(each)) : [house()],
  )
  const husband = house(saved?.husband)
  const others = childList(saved?.others)
  const [knowsParents, setKnowsParents] = createSignal<'yes' | 'skip'>(
    saved?.knowsParents ?? 'skip',
  )
  const father = personBox(saved?.father)
  const mother = personBox(saved?.mother)
  const mothersChildren = childList(saved?.mothersChildren)
  const [fathersWives, setFathersWives] = createSignal<House[]>(
    saved?.fathersWives.map((each) => house(each)) ?? [],
  )
  const fathersChildren = childList(saved?.fathersChildren)
  const [note, setNote] = createSignal(saved?.note ?? '')

  createEffect(
    () =>
      JSON.stringify({
        from: from(),
        married: married(),
        wives: wives().map(savedHouse),
        husband: savedHouse(husband),
        others: others.boxes().map(savedPerson),
        knowsParents: knowsParents(),
        father: savedPerson(father),
        mother: savedPerson(mother),
        mothersChildren: mothersChildren.boxes().map(savedPerson),
        fathersWives: fathersWives().map(savedHouse),
        fathersChildren: fathersChildren.boxes().map(savedPerson),
        note: note(),
      } satisfies Draft),
    (draft) => writeDraft(props.token, draft),
  )
  /** What is on the "Is this right?" screen, when it is showing. */
  const [checking, setChecking] = createSignal<ReturnType<typeof answer>>()

  const fatherNamed = () => knowsParents() === 'yes' && !!father.name().trim()
  const motherNamed = () => knowsParents() === 'yes' && !!mother.name().trim()

  const houses = () => (married() === 'wives' ? wives() : married() === 'husband' ? [husband] : [])
  const inHouses = (list: House[]) =>
    list.reduce((count, each) => count + 1 + each.children.boxes().length, 0)
  const full = () =>
    inHouses(houses()) +
      others.boxes().length +
      (knowsParents() === 'yes' ? 2 : 0) +
      (motherNamed() ? mothersChildren.boxes().length : 0) +
      (fatherNamed() ? inHouses(fathersWives()) + fathersChildren.boxes().length : 0) >=
    MAX_ANSWER_PEOPLE

  const spouseName = (spouse: House, index: number) =>
    spouse.name().trim() || (married() === 'husband' ? 'the husband' : `wife ${index + 1}`)

  const answer = (): { answer: FormAnswer; photos: PhotoToSend[] } => {
    const people: NonNullable<FormAnswer['people']>[number][] = []
    const shown: PhotoToSend[] = []
    const show = (of: string, box: string, name: string) => {
      const photo = photos?.of(box)
      if (photo) shown.push({ ...photo, of, name })
    }
    show(ANCHOR_KEY, ANCHOR_KEY, props.firstName)
    /** A box with no name adds nobody. */
    const add = (box: PersonBox, sex?: Sex): string | undefined => {
      const name = box.name().trim().slice(0, MAX_ANSWER_NAME).trim()
      if (!name) return undefined
      const key = `p${people.length + 1}`
      const born = box.born().trim().slice(0, MAX_ANSWER_DATE)
      const died = box.died().trim().slice(0, MAX_ANSWER_DATE)
      people.push({
        key,
        name,
        ...(sex ? { sex } : {}),
        ...(born ? { born } : {}),
        ...(died ? { died } : {}),
      })
      show(key, box.id, name)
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
    const childrenOf = (list: ChildList, parents: string[]) =>
      list.boxes().flatMap((box) => {
        const child = add(box)
        return child ? [{ child, parents }] : []
      })
    const children = [...spouses, { key: undefined, children: others }].flatMap(
      ({ key, children: list }) => childrenOf(list, key ? [ANCHOR_KEY, key] : [ANCHOR_KEY]),
    )
    const marriages: NonNullable<FormAnswer['unions']>[number][] = [...unions]
    const dad = fatherNamed() ? add(father, 'male') : undefined
    const mum = motherNamed() ? add(mother, 'female') : undefined
    const parents = [dad, mum].filter((key) => key !== undefined)
    if (dad && mum) marriages.push({ partners: [dad, mum] })
    if (parents.length) children.push({ child: ANCHOR_KEY, parents })
    if (mum) children.push(...childrenOf(mothersChildren, parents))
    if (dad) {
      for (const wife of fathersWives()) {
        const key = add(wife, 'female')
        if (key) marriages.push({ partners: [dad, key] })
        children.push(...childrenOf(wife.children, key ? [dad, key] : [dad]))
      }
      children.push(...childrenOf(fathersChildren, [dad]))
    }
    const said = note().trim()
    return {
      answer: {
        from: from().trim().slice(0, MAX_ANSWER_NAME),
        ...(said ? { note: said } : {}),
        people,
        unions: marriages,
        children,
      },
      photos: shown,
    }
  }

  const noteTooLong = () => note().trim().length > MAX_ANSWER_NOTE

  const check = () => {
    if (!from().trim()) {
      props.onProblem('')
      return setFromError('Type your name first.')
    }
    if (noteTooLong()) return props.onProblem('Make your note shorter.')
    const ready = answer()
    if (ready.answer.people!.length > MAX_ANSWER_PEOPLE) {
      return props.onProblem(`That is more than ${MAX_ANSWER_PEOPLE} people. Take some names out.`)
    }
    props.onProblem('')
    setChecking(ready)
  }

  return (
    <Show
      when={checking()}
      fallback={
        <form
          class="task-form their-side"
          novalidate
          onSubmit={(event: Event) => {
            event.preventDefault()
            check()
            // The name is at the top, far from Next.
            const form = event.target as HTMLFormElement
            requestAnimationFrame(() => {
              const wrong = form.querySelector<HTMLElement>('[aria-invalid="true"]')
              wrong?.focus()
              // Focusing alone can leave the box partly off screen.
              wrong?.scrollIntoView({ block: 'center' })
            })
          }}
        >
          <TextField
            label="Your name"
            error={fromError()}
            value={from()}
            onValueChange={(value) => {
              setFrom(value)
              setFromError('')
            }}
          />
          <p>Answer what you know. You can skip anything.</p>
          <p>
            Write dates your own way, like “about 1975”. Leave “Died” empty for anyone still living.
          </p>
          <Show when={photos}>
            {(tray) => <PhotoField tray={tray()} id={ANCHOR_KEY} name={props.firstName} />}
          </Show>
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
                  <PersonFields
                    label={`Wife ${index() + 1}`}
                    hint={index() === 0 ? 'Start with the first wife.' : undefined}
                    box={wife}
                    photos={photos}
                  />
                  <Children
                    title={`Children of ${spouseName(wife, index())}`}
                    list={wife.children}
                    full={full()}
                    photos={photos}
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
            <PersonFields label="Husband’s name" box={husband} photos={photos} />
            <Children
              title={`Children of ${spouseName(husband, 0)}`}
              list={husband.children}
              full={full()}
              photos={photos}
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
            photos={photos}
          />
          <ChoiceGroup
            legend={`Do you know ${possessive(props.firstName)} parents?`}
            value={knowsParents()}
            onValueChange={setKnowsParents}
            choices={[
              { value: 'yes', label: 'Yes, one or both' },
              { value: 'skip', label: 'Skip this' },
            ]}
          />
          <Show when={knowsParents() === 'yes'}>
            <PersonFields
              label={`${possessive(props.firstName)} father`}
              box={father}
              photos={photos}
            />
            <PersonFields
              label={`${possessive(props.firstName)} mother`}
              box={mother}
              photos={photos}
            />
            <Show when={!fatherNamed() && !motherNamed()}>
              <p>Name a parent to add brothers and sisters.</p>
            </Show>
          </Show>
          <Show when={motherNamed()}>
            <Children
              title={`Other children of ${mother.name().trim()}`}
              list={mothersChildren}
              full={full()}
              photos={photos}
              siblings
            />
          </Show>
          <Show when={fatherNamed()}>
            <For each={fathersWives()}>
              {(wife, index) => (
                <>
                  <PersonFields
                    label={`Another wife of ${father.name().trim()} ${index() + 1}`}
                    box={wife}
                    photos={photos}
                  />
                  <Children
                    title={`Children of ${wife.name().trim() || `other wife ${index() + 1}`}`}
                    list={wife.children}
                    full={full()}
                    photos={photos}
                    siblings
                  />
                </>
              )}
            </For>
            <Button
              variant="secondary"
              block
              type="button"
              disabled={full()}
              onClick={() => setFathersWives((before) => [...before, house()])}
            >
              Add another wife of {father.name().trim()}
            </Button>
            <Children
              title={`Children of ${father.name().trim()}, mother not known`}
              list={fathersChildren}
              full={full()}
              photos={photos}
              siblings
            />
          </Show>
          <Show when={photos?.full()}>
            <p role="status">That is {MAX_ANSWER_PHOTOS} photos, the most one answer can hold.</p>
          </Show>
          <Show when={full()}>
            <p role="status">That is {MAX_ANSWER_PEOPLE} people, the most one answer can hold.</p>
          </Show>
          <TextArea
            label="Anything else? (optional)"
            hint={`A note for the relative who asked, up to ${MAX_ANSWER_NOTE} letters.`}
            error={noteTooLong() ? `Make this ${MAX_ANSWER_NOTE} letters or fewer.` : undefined}
            defaultValue={note()}
            onValueChange={setNote}
          />
          <Button block type="submit">
            Next
          </Button>
        </form>
      }
    >
      {(ready) => (
        <IsThisRight
          firstName={props.firstName}
          answer={ready().answer}
          photos={ready().photos}
          busy={props.busy}
          onSend={() => props.onSend(ready().answer, ready().photos)}
          onChange={() => setChecking(undefined)}
        />
      )}
    </Show>
  )
}

/** The page for the one link in the fragment. */
const LinkPage = (props: { fragment: string }) => {
  const fragment = props.fragment
  const [link, setLink] = createSignal<FormLink>()
  const [broken, setBroken] = createSignal(!fragment)
  const [sent, setSent] = createSignal(false)
  const [loading, setLoading] = createSignal(!!fragment)
  const [failed, setFailed] = createSignal(false)
  const [dead, setDead] = createSignal('')
  const task = useTask(explain)

  onSettled(() => {
    if (!fragment) return
    const open = async () => {
      await init()
      let opened: FormLink
      try {
        opened = parseFormLink(fragment)
      } catch (error) {
        console.warn(error)
        setBroken(true)
        return
      }
      const why = await whyDead(opened.token)
      if (why) setDead(why)
      else setLink(opened)
    }
    void open()
      .catch((error: unknown) => {
        console.warn(error)
        setFailed(true)
      })
      .finally(() => setLoading(false))
  })

  /** The photos the server has, so that trying again does not send them again. */
  const uploaded = new Map<Uint8Array, { id: string; hash: string }>()

  const sendPhoto = async (opened: FormLink, photo: Uint8Array) => {
    const before = uploaded.get(photo)
    if (before) return before
    const { sealed, hash } = sealFormPhoto(opened, photo)
    const { id } = await api((c) =>
      c.forms.sendPhoto({ headers: { 'x-tawi-form-token': opened.token }, payload: sealed }),
    )
    uploaded.set(photo, { id, hash })
    return { id, hash }
  }

  const send = (answer: FormAnswer, chosen: PhotoToSend[]) =>
    task.run(async () => {
      const opened = link()!
      const photos: NonNullable<FormAnswer['photos']>[number][] = []
      for (const { of, bytes } of chosen) photos.push({ of, ...(await sendPhoto(opened, bytes)) })
      const some = photos.length > 0
      const sealed = sealFormAnswer(opened, some ? { ...answer, photos } : answer)
      const ids = photos.map((photo) => photo.id)
      try {
        await api((c) =>
          c.forms.submit({
            payload: { token: opened.token, sealed, ...(some ? { photos: ids } : {}) },
          }),
        )
      } catch (error) {
        // The server gave up waiting for the answer and deleted them.
        if (refusal(error) === 'BadRequest') uploaded.clear()
        throw error
      }
      clearDraft(opened.token)
      setSent(true)
      // The link is a secret: keep it out of the browser's history. Another link opened while this
      // one was sending stays.
      if (window.location.hash.slice(1) === fragment) {
        window.history.replaceState(window.history.state, '', '/f')
      }
    })

  return (
    <Screen title="Tell us about your family" root>
      <Show when={broken()}>
        <p>Ask your relative to send the link again, then open it on this phone.</p>
      </Show>
      <Show when={dead()}>
        <p role="status">{dead()}</p>
      </Show>
      <Show when={failed()}>
        <p role="alert">Tawi could not open this page. Check your internet and try again.</p>
        <Button block type="button" onClick={() => window.location.reload()}>
          Try again
        </Button>
      </Show>
      <Show when={link()}>
        {(opened) => (
          <Show
            when={!sent()}
            fallback={
              <p role="status">
                Sent. Only your relative, and those who help them look after the family, can read
                it.
              </p>
            }
          >
            <p class="their-side">
              A relative is asking about {possessive(opened().firstName)} side of the family. You do
              not need an account.
            </p>
            <Questions
              token={opened().token}
              firstName={opened().firstName}
              busy={task.busy()}
              onSend={(answer, photos) => void send(answer, photos)}
              onProblem={task.setProblem}
            />
          </Show>
        )}
      </Show>
      <Working busy={loading() || task.busy()} />
      <Problem text={task.problem()} />
    </Screen>
  )
}

const TheirSide = () => {
  const [address, setAddress] = createSignal({ fragment: window.location.hash.slice(1) })

  // Opening another link in this tab changes only the fragment, so nothing reloads.
  onSettled(() => {
    const follow = () => {
      const fragment = window.location.hash.slice(1)
      if (fragment) setAddress({ fragment })
    }
    window.addEventListener('hashchange', follow)
    return () => window.removeEventListener('hashchange', follow)
  })

  return (
    <Show when={address()} keyed>
      {(current) => <LinkPage fragment={current.fragment} />}
    </Show>
  )
}

export default TheirSide

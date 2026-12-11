/** At the top of a person's page: their photo, or their initials and a way to add one. */
import type { MediaAsset, PersonId } from '@tawi/domain'
import { createEffect, createSignal, Show, untrack } from 'solid-js'
import { nameOf } from '../../data/words'
import { loadPhoto } from '../../photos/load'
import type { Prepared } from '../../photos/prepare'
import { mayChange, type Family } from '../../state/family'
import { Button } from '../../ui/button'
import { Problem, Working } from '../account/parts'
import { useTask } from '../account/task'
import { explainSharing } from '../sharing/explain'

const portraitOf = (family: Family, id: PersonId): MediaAsset | undefined => {
  const refs = Object.values(family.state.persons[id]?.mediaRefs ?? {})
  // Two phones may each have added one while apart: every phone then shows the same one.
  return refs
    .filter((ref) => ref.role === 'portrait')
    .map((ref) => ref.mediaId)
    .toSorted()
    .map((mediaId) => family.state.media[mediaId])
    .find((asset) => asset !== undefined)
}

const initials = (name: string): string => {
  const words = name.split(/\s+/).filter(Boolean)
  const ends = words.length > 1 ? [words[0]!, words.at(-1)!] : words
  return ends.map((word) => [...word][0]!.toUpperCase()).join('')
}

const jpegUrl = (jpeg: Uint8Array): string =>
  URL.createObjectURL(new Blob([jpeg as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }))

const Portrait = (props: { asset: MediaAsset; name: string }) => {
  const [url, setUrl] = createSignal('')
  const [failed, setFailed] = createSignal(false)
  const [attempt, setAttempt] = createSignal(0)
  const again = () => {
    setFailed(false)
    setAttempt((n) => n + 1)
  }

  createEffect(
    () => `${props.asset.blobId} ${attempt()}`,
    () => {
      let gone = false
      let made = ''
      loadPhoto(untrack(() => props.asset)).then(
        (jpeg) => {
          if (gone) return
          made = jpegUrl(jpeg)
          setUrl(made)
        },
        (error: unknown) => {
          console.warn(error)
          if (!gone) setFailed(true)
        },
      )
      window.addEventListener('online', again)
      return () => {
        gone = true
        window.removeEventListener('online', again)
        if (made) URL.revokeObjectURL(made)
      }
    },
  )

  return (
    <div class="person-photo">
      <Show
        when={url()}
        fallback={
          <>
            <div class="photo-initials" aria-hidden="true">
              {initials(props.name)}
            </div>
            <Show when={failed()} fallback={<p role="status">Getting the photo…</p>}>
              <p role="status">The photo needs internet the first time.</p>
              <Button variant="secondary" onClick={again}>
                Try again
              </Button>
            </Show>
          </>
        }
      >
        <img class="photo" src={url()} alt={`Photo of ${props.name}`} width="640" height="640" />
      </Show>
    </div>
  )
}

const explain = (error: unknown): string =>
  (error as Error)?.message === 'not-a-picture'
    ? 'Tawi could not open that picture. Choose another one.'
    : explainSharing(error)

const AddPhoto = (props: { id: PersonId; name: string }) => {
  const [open, setOpen] = createSignal(false)
  const [chosen, setChosen] = createSignal<{ photo: Prepared; url: string }>()
  const task = useTask(explain)
  let camera: HTMLInputElement | undefined
  let library: HTMLInputElement | undefined

  createEffect(
    () => chosen()?.url,
    (url) => (url ? () => URL.revokeObjectURL(url) : undefined),
  )

  const save = async (photo: Prepared) => {
    const { savePhoto } = await import('../../photos/save')
    await savePhoto(props.id, photo)
  }

  const pick = (event: Event) => {
    const input = event.currentTarget as HTMLInputElement
    const file = input.files?.[0]
    // So that choosing the same picture again still counts as a choice.
    input.value = ''
    if (!file) return
    void task.run(async () => {
      setChosen(undefined)
      const { preparePhoto } = await import('../../photos/prepare')
      const photo = await preparePhoto(file)
      setChosen({ photo, url: jpegUrl(photo.full) })
      await save(photo)
    })
  }

  const choices = () => (
    <div class="button-row">
      <Button variant="secondary" disabled={task.busy()} onClick={() => camera!.click()}>
        Take a photo
      </Button>
      <Button variant="secondary" disabled={task.busy()} onClick={() => library!.click()}>
        Choose a photo
      </Button>
    </div>
  )

  return (
    <div class="person-photo">
      <input
        ref={(el) => (camera = el)}
        type="file"
        accept="image/*"
        capture="environment"
        aria-label="Photo from the camera"
        hidden
        onChange={pick}
      />
      <input
        ref={(el) => (library = el)}
        type="file"
        accept="image/*"
        aria-label="Photo from this phone"
        hidden
        onChange={pick}
      />
      <Show
        when={chosen()}
        fallback={
          <>
            <button
              type="button"
              class="photo-add"
              aria-expanded={open() ? 'true' : 'false'}
              onClick={() => setOpen(!open())}
            >
              <span class="photo-initials" aria-hidden="true">
                {initials(props.name)}
              </span>
              <span>Add a photo</span>
            </button>
            <Show when={open()}>{choices()}</Show>
          </>
        }
      >
        {(picture) => (
          <>
            <img class="photo" src={picture().url} alt="The photo you chose" />
            <p>Everyone in this family will see this photo.</p>
            <Show when={!task.busy()}>
              <Button onClick={() => task.run(() => save(picture().photo))}>Try again</Button>
              {choices()}
            </Show>
          </>
        )}
      </Show>
      <Working busy={task.busy()} text="Saving the photo…" />
      <Problem text={task.problem()} />
    </div>
  )
}

const PersonPhoto = (props: { id: PersonId; family: Family }) => {
  const name = () => nameOf(props.family.state, props.id)
  return (
    <Show
      when={portraitOf(props.family, props.id)}
      fallback={
        <Show
          when={mayChange()}
          fallback={
            <div class="photo-initials" aria-hidden="true">
              {initials(name())}
            </div>
          }
        >
          <AddPhoto id={props.id} name={name()} />
        </Show>
      }
    >
      {(asset) => <Portrait asset={asset()} name={name()} />}
    </Show>
  )
}

export default PersonPhoto

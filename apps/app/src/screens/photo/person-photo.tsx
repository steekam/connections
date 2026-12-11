/** At the top of a person's page: their photo, or their initials and a way to add one. */
import { removePortrait, type MediaAsset, type PersonId } from '@tawi/domain'
import type { JSX } from '@solidjs/web'
import { createEffect, createSignal, lazy, Loading, Show, untrack } from 'solid-js'
import { nameOf } from '../../data/words'
import { loadPhoto } from '../../photos/load'
import { portraitOf } from '../../photos/portrait'
import type { Frame, Prepared } from '../../photos/prepare'
// Not on demand: Safari remembers a script that failed to load, so Try again could never work.
import { savePhoto } from '../../photos/save'
import { useThumbnail } from '../../photos/thumbnails'
import { photoUrl } from '../../photos/variants'
import { change, mayChange, type Family } from '../../state/family'
import { refusal } from '../../account/api'
import { Button } from '../../ui/button'
import { Problem, Working } from '../account/parts'
import { useTask } from '../account/task'
import { explainSharing } from '../sharing/explain'

const FramePhoto = lazy(() => import('./frame-photo'))

const initials = (name: string): string => {
  const words = name.split(/\s+/).filter(Boolean)
  const ends = words.length > 1 ? [words[0]!, words.at(-1)!] : words
  return ends.map((word) => [...word][0]!.toUpperCase()).join('')
}

/** The one place that shows the full photo. Its thumbnail stands in until it arrives. */
const Portrait = (props: { asset: MediaAsset; name: string }) => {
  const small = useThumbnail(
    () => props.asset.thumbnail,
    () => true,
  )
  const [url, setUrl] = createSignal('')
  const [failed, setFailed] = createSignal<'offline' | 'lost' | undefined>()
  const [attempt, setAttempt] = createSignal(0)
  const again = () => {
    setFailed(undefined)
    setAttempt((n) => n + 1)
  }

  createEffect(
    () => `${props.asset.blobId} ${attempt()}`,
    () => {
      let gone = false
      let made = ''
      loadPhoto(untrack(() => props.asset)).then(
        (picture) => {
          if (gone) return
          made = photoUrl(picture)
          setUrl(made)
        },
        (error: unknown) => {
          console.warn(error)
          if (!gone) setFailed(refusal(error) === 'NotFound' ? 'lost' : 'offline')
        },
      )
      window.addEventListener('online', again)
      return () => {
        gone = true
        window.removeEventListener('online', again)
        if (made) URL.revokeObjectURL(made)
        setUrl('')
        setFailed(undefined)
      }
    },
  )

  return (
    <div class="person-photo">
      <Show
        when={url() || small()}
        fallback={
          <>
            <div class="photo-initials" aria-hidden="true">
              {initials(props.name)}
            </div>
            <Show when={!failed()}>
              <p role="status">Getting the photo…</p>
            </Show>
          </>
        }
      >
        {(src) => (
          <img class="photo" src={src()} alt={`Photo of ${props.name}`} width="640" height="640" />
        )}
      </Show>
      <Show when={failed()}>
        <Show
          when={failed() === 'offline'}
          fallback={<p role="status">Tawi no longer has this photo.</p>}
        >
          <p role="status">The photo needs internet the first time.</p>
          <Button variant="secondary" onClick={again}>
            Try again
          </Button>
        </Show>
      </Show>
    </div>
  )
}

const explain = (error: unknown): string =>
  (error as Error)?.message === 'not-a-picture'
    ? 'Tawi could not open that picture. Choose another one.'
    : explainSharing(error)

/** Adds a photo, or changes or removes the one there is, which is shown as `children`. */
const EditPhoto = (props: {
  id: PersonId
  name: string
  hasPhoto: boolean
  children: JSX.Element
}) => {
  const [open, setOpen] = createSignal(false)
  /** A picture that has been picked and is waiting to be framed. */
  const [picked, setPicked] = createSignal<File>()
  const [chosen, setChosen] = createSignal<{ photo: Prepared; url: string }>()
  /** The server takes no more photos for now, so there is nothing to try again. */
  const [full, setFull] = createSignal(false)
  const task = useTask((error) => {
    setFull(['PhotoSpaceFull', 'TooManyUploadsToday'].includes(refusal(error) ?? ''))
    return explain(error)
  })
  let camera: HTMLInputElement | undefined
  let library: HTMLInputElement | undefined

  createEffect(
    () => chosen()?.url,
    (url) => (url ? () => URL.revokeObjectURL(url) : undefined),
  )

  const close = () => {
    setPicked(undefined)
    setChosen(undefined)
    setOpen(false)
    task.setProblem('')
  }

  const remove = () => {
    change(`Removed the photo of ${props.name}.`, (state) => removePortrait(state, props.id))
  }

  const save = async (photo: Prepared) => {
    await savePhoto(props.id, photo)
    close()
  }

  const pick = (event: Event) => {
    const input = event.currentTarget as HTMLInputElement
    const file = input.files?.[0]
    // So that choosing the same picture again still counts as a choice.
    input.value = ''
    if (!file) return
    setChosen(undefined)
    setFull(false)
    task.setProblem('')
    setPicked(file)
  }

  const saveFramed = (file: File, frame: Frame) =>
    task.run(async () => {
      const { preparePhoto } = await import('../../photos/prepare')
      const photo = await preparePhoto(file, frame)
      setChosen({ photo, url: photoUrl(photo.full) })
      setPicked(undefined)
      await save(photo)
    })

  const unreadable = (error: unknown) => {
    setPicked(undefined)
    task.setProblem(explain(error))
  }

  const choices = () => (
    <div class="button-row">
      <Button variant="secondary" disabled={task.busy()} onClick={() => camera!.click()}>
        Take a photo
      </Button>
      <Button variant="secondary" disabled={task.busy()} onClick={() => library!.click()}>
        Choose a photo
      </Button>
      <Show when={props.hasPhoto}>
        <Button variant="quiet" disabled={task.busy()} onClick={close}>
          Keep the old photo
        </Button>
      </Show>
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
          <Show
            when={picked()}
            fallback={
              <>
                <Show
                  when={props.hasPhoto}
                  fallback={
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
                  }
                >
                  {props.children}
                  <Show when={!open()}>
                    <div class="button-row">
                      <Button variant="secondary" onClick={() => setOpen(true)}>
                        Change photo
                      </Button>
                      <Button variant="secondary" onClick={remove}>
                        Remove photo
                      </Button>
                    </div>
                  </Show>
                </Show>
                <Show when={open()}>{choices()}</Show>
              </>
            }
          >
            {(file) => (
              <Loading>
                <FramePhoto
                  file={file()}
                  busy={task.busy()}
                  onSave={(frame) => saveFramed(file(), frame)}
                  onCancel={close}
                  onUnreadable={unreadable}
                />
              </Loading>
            )}
          </Show>
        }
      >
        {(picture) => (
          <>
            <img class="photo" src={picture().url} alt="The photo you chose" />
            <p>Everyone in this family will see this photo.</p>
            <Show when={!task.busy()}>
              <Show when={!full()}>
                <Button onClick={() => task.run(() => save(picture().photo))}>Try again</Button>
              </Show>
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
  const asset = () => portraitOf(props.family.state, props.id)
  const portrait = () => (
    <Show when={asset()}>{(shown) => <Portrait asset={shown()} name={name()} />}</Show>
  )
  return (
    <Show
      when={mayChange()}
      fallback={
        <Show
          when={asset()}
          fallback={
            <div class="photo-initials" aria-hidden="true">
              {initials(name())}
            </div>
          }
        >
          {portrait()}
        </Show>
      }
    >
      <EditPhoto id={props.id} name={name()} hasPhoto={asset() !== undefined}>
        {portrait()}
      </EditPhoto>
    </Show>
  )
}

export default PersonPhoto

/** Photos a relative adds to their answer. Like what they type, they are kept in this tab. */
import { MAX_ANSWER_PHOTOS } from '@tawi/domain'
import { createSignal, Show } from 'solid-js'
import { photoUrl } from '../../photos/variants'
import { Button } from '../../ui/button'
import { Problem, Working } from '../account/parts'
import { useTask } from '../account/task'
import { PickPhoto } from '../photo/pick-photo'

type Photo = { bytes: Uint8Array; url: string }

/** A photo ready to send: which person in the answer it is of, and their name. */
export type PhotoToSend = Photo & { of: string; name: string }

export const WHO_SEES =
  'Photos go to the relative who sent you this link. If they add one, everyone in their family will see it.'

const toText = (bytes: Uint8Array) =>
  btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''))
const fromText = (text: string) => Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0))

const readPhotos = (key: string): [string, Photo][] => {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) ?? '{}') as Record<string, string>
    return Object.entries(saved).map(([id, text]) => {
      const bytes = fromText(text)
      return [id, { bytes, url: photoUrl(bytes) }]
    })
  } catch (error) {
    console.warn(error)
    return []
  }
}

/** The photos of one answer, by the id of the box each is in. */
export const photoTray = (key: string) => {
  const [photos, setPhotos] = createSignal<ReadonlyMap<string, Photo>>(new Map(readPhotos(key)))
  const put = (id: string, bytes: Uint8Array | undefined) => {
    const next = new Map(photos())
    if (bytes) next.set(id, { bytes, url: photoUrl(bytes) })
    else next.delete(id)
    setPhotos(next)
    try {
      const texts = [...next].map(([box, photo]) => [box, toText(photo.bytes)])
      sessionStorage.setItem(key, JSON.stringify(Object.fromEntries(texts)))
    } catch (error) {
      console.warn(error)
    }
  }
  return {
    of: (id: string) => photos().get(id),
    put,
    full: () => photos().size >= MAX_ANSWER_PHOTOS,
  }
}
export type PhotoTray = ReturnType<typeof photoTray>

export const PhotoField = (props: { tray: PhotoTray; id: string; name: string }) => {
  const [open, setOpen] = createSignal(false)
  const task = useTask(() => 'Tawi could not open that picture. Choose another one.')
  const pick = (file: File) =>
    void task.run(async () => {
      const { preparePhoto } = await import('../../photos/prepare')
      props.tray.put(props.id, (await preparePhoto(file)).full)
      setOpen(false)
    })

  return (
    <div class="person-photo">
      <Show
        when={props.tray.of(props.id)}
        fallback={
          <Show when={!props.tray.full()}>
            <Show
              when={open()}
              fallback={
                <Button variant="secondary" type="button" onClick={() => setOpen(true)}>
                  Add a photo of {props.name}
                </Button>
              }
            >
              <p>{WHO_SEES}</p>
              <PickPhoto disabled={task.busy()} onPick={pick} />
            </Show>
          </Show>
        }
      >
        {(photo) => (
          <>
            <img
              class="photo photo-sent"
              src={photo().url}
              alt={`Photo of ${props.name}`}
              width="640"
              height="640"
            />
            <p>Photo of {props.name}</p>
            <Button
              variant="secondary"
              type="button"
              onClick={() => props.tray.put(props.id, undefined)}
            >
              Remove photo
            </Button>
          </>
        )}
      </Show>
      <Show when={task.busy()}>
        <Working busy text="Opening the photo…" />
      </Show>
      <Problem text={task.problem()} />
    </div>
  )
}

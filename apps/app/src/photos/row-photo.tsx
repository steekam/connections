/** A person's small photo at the end of their row. */
import type { PersonId, TreeState } from '@tawi/domain'
import { createSignal, onSettled, Show } from 'solid-js'
import { PHOTOS } from '../config'
import type { PhotoFile } from './load'
import { portraitOf } from './portrait'
import { useThumbnail } from './thumbnails'

const Thumbnail = (props: { file: PhotoFile }) => {
  let box!: HTMLSpanElement
  const [seen, setSeen] = createSignal(false)
  onSettled(() => {
    const observer = new IntersectionObserver((entries) => setSeen(entries.at(-1)!.isIntersecting))
    observer.observe(box)
    return () => observer.disconnect()
  })
  const url = useThumbnail(() => props.file, seen)

  // The name beside it says who this is, so the picture says nothing more to a screen reader.
  return (
    <span class="row-photo" ref={(el) => (box = el)}>
      <Show when={url()}>{(src) => <img src={src()} alt="" width="160" height="160" />}</Show>
    </span>
  )
}

/** Nothing at all for someone with no photo. */
export const RowPhoto = (props: { state: TreeState; id: PersonId }) => (
  <Show when={PHOTOS && portraitOf(props.state, props.id)?.thumbnail}>
    {(file) => <Thumbnail file={file()} />}
  </Show>
)

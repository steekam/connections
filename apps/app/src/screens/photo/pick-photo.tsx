/** Two buttons, since some phones' own picker hides the camera. */
import type { JSX } from '@solidjs/web'
import { Button } from '../../ui/button'

export const PickPhoto = (props: {
  disabled: boolean
  onPick: (file: File) => void
  children?: JSX.Element
}) => {
  let camera: HTMLInputElement | undefined
  let library: HTMLInputElement | undefined

  const pick = (event: Event) => {
    const input = event.currentTarget as HTMLInputElement
    const file = input.files?.[0]
    // So that choosing the same picture again still counts as a choice.
    input.value = ''
    if (file) props.onPick(file)
  }

  return (
    <div class="button-row">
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
      <Button
        variant="secondary"
        type="button"
        disabled={props.disabled}
        onClick={() => camera!.click()}
      >
        Take a photo
      </Button>
      <Button
        variant="secondary"
        type="button"
        disabled={props.disabled}
        onClick={() => library!.click()}
      >
        Choose a photo
      </Button>
      {props.children}
    </div>
  )
}

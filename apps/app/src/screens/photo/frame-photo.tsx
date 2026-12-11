/**
 * Between picking a picture and saving it: a square to put the face in. It starts in the middle,
 * so most people only press "Save photo". Drag or the arrow keys move it, the slider comes closer.
 */
import { createEffect, createSignal, onSettled, Show } from 'solid-js'
import { CENTRE, draw, openPicture, squareOf, type Frame } from '../../photos/prepare'
import { FULL } from '../../photos/variants'
import { Button } from '../../ui/button'

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [1, 0],
  ArrowRight: [-1, 0],
  ArrowUp: [0, 1],
  ArrowDown: [0, -1],
}

const FramePhoto = (props: {
  file: File
  busy: boolean
  onSave: (frame: Frame) => void
  onCancel: () => void
  onUnreadable: (error: unknown) => void
}) => {
  const [picture, setPicture] = createSignal<ImageBitmap>()
  const [frame, setFrame] = createSignal(CENTRE)
  let canvas: HTMLCanvasElement | undefined
  let finger: { id: number; x: number; y: number } | undefined

  onSettled(() => {
    let gone = false
    let opened: ImageBitmap | undefined
    openPicture(props.file).then(
      (bitmap) => {
        if (gone) return bitmap.close()
        opened = bitmap
        setPicture(bitmap)
      },
      (error: unknown) => {
        if (!gone) props.onUnreadable(error)
      },
    )
    return () => {
      gone = true
      opened?.close()
    }
  })

  createEffect(
    () => ({ bitmap: picture(), at: frame() }),
    ({ bitmap, at }) => {
      if (bitmap) draw(canvas!, bitmap, at)
    },
  )

  /** Moves the picture under the square by this much of the square's width and height. */
  const move = (right: number, down: number) => {
    const bitmap = picture()
    if (!bitmap) return
    setFrame((at) => {
      const { left, top, side } = squareOf(bitmap, at)
      const next = squareOf(bitmap, {
        ...at,
        x: (left + side / 2 - right * side) / bitmap.width,
        y: (top + side / 2 - down * side) / bitmap.height,
      })
      // Kept inside the picture, so dragging back from an edge answers at once.
      return {
        ...at,
        x: (next.left + next.side / 2) / bitmap.width,
        y: (next.top + next.side / 2) / bitmap.height,
      }
    })
  }

  const onPointerDown = (event: PointerEvent) => {
    finger = { id: event.pointerId, x: event.clientX, y: event.clientY }
    canvas!.setPointerCapture(event.pointerId)
  }

  const onPointerMove = (event: PointerEvent) => {
    if (finger?.id !== event.pointerId) return
    const { width } = canvas!.getBoundingClientRect()
    move((event.clientX - finger.x) / width, (event.clientY - finger.y) / width)
    finger = { id: event.pointerId, x: event.clientX, y: event.clientY }
  }

  const onPointerUp = () => {
    finger = undefined
  }

  const onKeyDown = (event: KeyboardEvent) => {
    const arrow = ARROWS[event.key]
    if (!arrow) return
    event.preventDefault()
    move(arrow[0] / 10, arrow[1] / 10)
  }

  return (
    <>
      <p>Drag the photo to put the face in the middle.</p>
      <canvas
        ref={(el) => (canvas = el)}
        class="photo photo-frame"
        width={FULL.size}
        height={FULL.size}
        tabindex={0}
        role="img"
        aria-label="The part of the photo to keep. The arrow keys move it."
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onKeyDown={onKeyDown}
      />
      <label class="photo-zoom">
        Closer
        <input
          type="range"
          min="1"
          max="4"
          step="0.05"
          value="1"
          onInput={(event) => {
            const zoom = Number(event.currentTarget.value)
            setFrame((at) => ({ ...at, zoom }))
            // The edge may now be nearer than the square allows.
            move(0, 0)
          }}
        />
      </label>
      <p>Everyone in this family will see this photo.</p>
      <Show when={!props.busy}>
        <div class="button-row">
          <Button disabled={!picture()} onClick={() => props.onSave(frame())}>
            Save photo
          </Button>
          <Button variant="quiet" onClick={props.onCancel}>
            Cancel
          </Button>
        </div>
      </Show>
    </>
  )
}

export default FramePhoto

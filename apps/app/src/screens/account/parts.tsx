/** Pieces the account screens share. */
import jsQR from 'jsqr'
import { createSignal, onSettled, Show } from 'solid-js'
import { encode } from 'uqr'
import { Button } from '../../ui/button'
import { TextField } from '../../ui/text-field'

export const Problem = (props: { text: string }) => (
  <Show when={props.text}>
    <p class="problem" role="alert">
      {props.text}
    </p>
  </Show>
)

export const Working = (props: { busy: boolean; text?: string }) => (
  <p class="working" role="status">
    {props.busy ? (props.text ?? 'One moment…') : ''}
  </p>
)

export const QrCode = (props: { text: string; label: string }) => {
  const qr = () => encode(props.text, { border: 3 })
  const path = () =>
    qr()
      .data.flatMap((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : '')))
      .join('')
  return (
    <svg
      class="qr"
      role="img"
      aria-label={props.label}
      data-code={props.text}
      viewBox={`0 0 ${qr().size} ${qr().size}`}
      shape-rendering="crispEdges"
    >
      <rect width="100%" height="100%" fill="#fff" />
      <path d={path()} fill="#000" />
    </svg>
  )
}

/** The live camera only: no photos, pictures from the phone or pasted text (workflows.md 11). */
export const Scanner = (props: { onText: (text: string) => void }) => {
  const [failed, setFailed] = createSignal(false)
  let video: HTMLVideoElement | undefined

  onSettled(() => {
    const canvas = document.createElement('canvas')
    let stream: MediaStream | undefined
    let timer: ReturnType<typeof setInterval> | undefined
    let stopped = false
    let last = ''

    const look = () => {
      if (!video?.videoWidth) return
      canvas.width = video.videoWidth
      canvas.height = video.videoHeight
      const context = canvas.getContext('2d', { willReadFrequently: true })!
      context.drawImage(video, 0, 0)
      const image = context.getImageData(0, 0, canvas.width, canvas.height)
      const found = jsQR(image.data, image.width, image.height)?.data
      if (found && found !== last) {
        last = found
        props.onText(found)
      }
    }

    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
        })
        if (stopped) return stream.getTracks().forEach((track) => track.stop())
        video!.srcObject = stream
        await video!.play()
        timer = setInterval(look, 250)
      } catch (error) {
        console.warn(error)
        setFailed(true)
      }
    })()

    return () => {
      stopped = true
      clearInterval(timer)
      stream?.getTracks().forEach((track) => track.stop())
    }
  })

  return (
    <>
      <video class="scanner" ref={(el) => (video = el)} muted playsinline />
      <Show when={failed()}>
        <p class="problem" role="alert">
          Tawi could not use the camera. Allow the camera for Tawi, then try again.
        </p>
      </Show>
    </>
  )
}

/** A new password, with the one rule said first. */
export const PasswordField = (props: {
  label: string
  value: string
  onValueChange: (value: string) => void
  isNew?: boolean
  error?: string
}) => {
  const [shown, setShown] = createSignal(false)
  return (
    <div class="password-field">
      <TextField
        label={props.label}
        hint={
          props.isNew ? 'At least 10 letters. A few words you can remember is best.' : undefined
        }
        type={shown() ? 'text' : 'password'}
        value={props.value}
        onValueChange={props.onValueChange}
        autocomplete={props.isNew ? 'new-password' : 'current-password'}
        error={props.error}
      />
      <Button variant="quiet" onClick={() => setShown(!shown())}>
        {shown() ? 'Hide the password' : 'Show the password'}
      </Button>
    </div>
  )
}

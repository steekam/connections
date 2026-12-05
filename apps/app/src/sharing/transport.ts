/** The sync engine's `Transport` over the Worker's WebSocket. */
import { decodeServerMessage, encodeClientMessage, type Transport } from '@tawi/sync/protocol'
import { Result } from 'effect'
import { timing, traceparent } from '../support/telemetry'

export const webSocketTransport = (
  treeId: string,
  options: {
    /** Signs in again when the session has ended. */
    ensureSession: () => Promise<void>
    /** The socket would not open: the caller finds out why. */
    refused: () => void
    /** The trace of this connection, as a `traceparent`. A WebSocket cannot set a header, so it goes in the address. */
    traceparent?: () => string
  },
): Transport => ({
  async connect({ message, closed }) {
    await options.ensureSession()
    const url = new URL(`/sync/${treeId}`, window.location.href)
    url.searchParams.set('traceparent', (options.traceparent ?? traceparent)())
    url.protocol = url.protocol === 'http:' ? 'ws:' : 'wss:'
    const socket = new WebSocket(url)
    socket.binaryType = 'arraybuffer'
    await new Promise<void>((resolve, reject) => {
      socket.onopen = () => resolve()
      socket.onclose = () => {
        options.refused()
        reject(new Error('no connection'))
      }
    })
    const lost = () => {
      window.removeEventListener('offline', drop)
      closed()
    }
    // A socket can stay "open" long after the internet has gone.
    const drop = () => {
      socket.onclose = null
      socket.close()
      lost()
    }
    // From the socket opening to the server saying it is caught up: one round trip of syncing.
    const opened = performance.now()
    let timed = false
    socket.onmessage = (event) => {
      const decoded = decodeServerMessage(new Uint8Array(event.data))
      // A frame this build cannot read means the stream is out of step: reconnect and re-sync
      // rather than ignore it and keep a connection that silently drops what the server says.
      if (Result.isFailure(decoded)) return drop()
      if (!timed && decoded.success.type === 'caught-up') {
        timed = true
        timing('sync_round_trip', performance.now() - opened)
      }
      message(decoded.success)
    }
    window.addEventListener('offline', drop)
    socket.onclose = lost
    return {
      send: (sent) => {
        if (socket.readyState === WebSocket.OPEN)
          socket.send(encodeClientMessage(sent) as BufferSource)
      },
      close: () => {
        window.removeEventListener('offline', drop)
        socket.onclose = null
        socket.close()
      },
    }
  },
})

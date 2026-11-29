/** The sync engine's `Transport` over the Worker's WebSocket. */
import { decodeServerMessage, encodeClientMessage, type Transport } from '@tawi/sync/protocol'

export const webSocketTransport = (
  treeId: string,
  options: {
    /** Signs in again when the session has ended. */
    ensureSession: () => Promise<void>
    /** The socket would not open: the caller finds out why. */
    refused: () => void
  },
): Transport => ({
  async connect({ message, closed }) {
    await options.ensureSession()
    const url = new URL(`/sync/${treeId}`, window.location.href)
    url.protocol = url.protocol === 'http:' ? 'ws:' : 'wss:'
    const socket = new WebSocket(url)
    socket.binaryType = 'arraybuffer'
    socket.onmessage = (event) => message(decodeServerMessage(new Uint8Array(event.data)))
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

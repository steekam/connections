/**
 * What a client and a tree's Durable Object say to each other over the WebSocket (data-schema
 * §2.4), and the binary frame each message travels in. No Yjs and no libsodium, so the Worker can
 * import it. Both sides decode with these schemas and trust nothing else.
 */
import { Schema } from 'effect'

const Bytes = Schema.Uint8Array
const Seq = Schema.Int

const Kind = Schema.Literals([
  'update',
  'snapshot',
  'inbox',
  'details-update',
  'details-snapshot',
  'details-inbox',
])

/** The reasons `checkEnvelopePush` of `@tawi/crypto/wire` gives. */
export const PushRejectionSchema = Schema.Literals([
  'rotating',
  'held',
  'uncertified',
  'wrong-stream',
  'wrong-device',
  'revoked',
  'role',
  'epoch-stale',
  'counter',
  'chain',
])

export const ClientMessage = Schema.Union([
  /** First message of a connection: what this device already has. */
  Schema.Struct({ type: Schema.Literal('hello'), lastSeq: Seq, logSeq: Seq }),
  /** One envelope at a time; the next is sent after `ack` or `rejected`. */
  Schema.Struct({ type: Schema.Literal('push'), envelope: Bytes }),
])
export type ClientMessage = typeof ClientMessage.Type

/** The newest envelope the server holds of one of this device's streams. */
export const StreamHead = Schema.Struct({ kind: Kind, counter: Seq, hash: Bytes })
export type StreamHead = typeof StreamHead.Type

export const ServerMessage = Schema.Union([
  /**
   * Membership log entries after `logSeq`, and every device certificate of the tree. Sent before
   * the envelopes that depend on them, also during a live connection.
   */
  Schema.Struct({
    type: Schema.Literal('log'),
    entries: Schema.Array(Bytes),
    certificates: Schema.Array(Bytes),
  }),
  /** Stored envelopes in `seq` order, the device's own included. */
  Schema.Struct({
    type: Schema.Literal('envelopes'),
    items: Schema.Array(Schema.Struct({ seq: Seq, envelope: Bytes })),
  }),
  /** The backlog after `hello` is complete. Live envelopes follow. */
  Schema.Struct({ type: Schema.Literal('caught-up'), seq: Seq }),
  /** `hash` is `envelopeDigest` of the pushed envelope. */
  Schema.Struct({ type: Schema.Literal('ack'), seq: Seq, hash: Bytes }),
  Schema.Struct({
    type: Schema.Literal('rejected'),
    hash: Bytes,
    reason: PushRejectionSchema,
    /** One per stream this device has in the tree. */
    heads: Schema.Array(StreamHead),
  }),
])
export type ServerMessage = typeof ServerMessage.Type

export type Connection = {
  send: (message: ClientMessage) => void
  close: () => void
}

/** WP-09 implements this over a WebSocket; `@tawi/sync/testing` has one in memory. */
export type Transport = {
  connect: (handlers: {
    /** Called in the order the server sent. */
    message: (message: ServerMessage) => void
    /** Called once, also after `close()` from this side or not at all in that case. */
    closed: () => void
  }) => Promise<Connection>
}

// --- Frames: u32 header length, JSON header, then each byte string as u32 length and bytes ----

const encodeFrame = (message: unknown): Uint8Array => {
  const blobs: Uint8Array[] = []
  const header = new TextEncoder().encode(
    JSON.stringify(message, function (this: Record<string, unknown>, key, value: unknown) {
      const raw = this[key]
      return raw instanceof Uint8Array ? { $b: blobs.push(raw) - 1 } : value
    }),
  )
  const parts = [header, ...blobs]
  const out = new Uint8Array(parts.reduce((total, part) => total + 4 + part.length, 0))
  const view = new DataView(out.buffer)
  let at = 0
  for (const part of parts) {
    view.setUint32(at, part.length)
    out.set(part, at + 4)
    at += 4 + part.length
  }
  return out
}

const decodeFrame = (frame: Uint8Array): unknown => {
  const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength)
  const parts: Uint8Array[] = []
  for (let at = 0; at < frame.length;) {
    const length = view.getUint32(at)
    if (at + 4 + length > frame.length) throw new RangeError('truncated frame')
    parts.push(frame.slice(at + 4, at + 4 + length))
    at += 4 + length
  }
  const [header, ...blobs] = parts
  return JSON.parse(new TextDecoder().decode(header), (_, value: unknown) =>
    typeof value === 'object' && value !== null && '$b' in value ? blobs[Number(value.$b)] : value,
  )
}

export const encodeClientMessage = (message: ClientMessage): Uint8Array => encodeFrame(message)
export const encodeServerMessage = (message: ServerMessage): Uint8Array => encodeFrame(message)

const decodeClient = Schema.decodeUnknownSync(ClientMessage)
const decodeServer = Schema.decodeUnknownSync(ServerMessage)

/** Throws for a frame that is not a message. */
export const decodeClientMessage = (frame: Uint8Array): ClientMessage =>
  decodeClient(decodeFrame(frame))
export const decodeServerMessage = (frame: Uint8Array): ServerMessage =>
  decodeServer(decodeFrame(frame))

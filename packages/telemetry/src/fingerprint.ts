import { errorTypes, type ErrorType } from './names'

/** The error's class name when it is one we know, otherwise `Other`. The message is never read. */
export const errorTypeOf = (error: unknown): ErrorType => {
  const name = (error as { name?: unknown } | null | undefined)?.name
  return errorTypes.find((type) => type === name) ?? 'Other'
}

const FRAME = /((?:assets\/)?[A-Za-z0-9_.-]{1,80}\.js):(\d{1,7}):(\d{1,7})/

/**
 * The first places in a stack that are in a built script, as `file:line:column`. Pass `origin` to
 * keep only frames from that origin (the phone), or leave it out when the runtime prints bare file
 * names (a Worker).
 */
export const parseFrames = (stack: unknown, origin?: string, max = 5): string[] => {
  if (typeof stack !== 'string') return []
  const frames: string[] = []
  for (const line of stack.split('\n')) {
    if (origin !== undefined && !line.includes(`${origin}/`)) continue
    const match = FRAME.exec(origin === undefined ? line : line.slice(line.indexOf(`${origin}/`)))
    if (match) frames.push(`${match[1]}:${match[2]}:${match[3]}`)
    if (frames.length === max) break
  }
  return frames
}

/** Drops the content hash a bundler adds to a file name: `index-Ab12CdEf.js` becomes `index.js`. */
const withoutHash = (frame: string): string => frame.replace(/-[A-Za-z0-9_-]{8}(?=\.js:)/, '')

/** FNV-1a, 32 bits, as 8 hex characters. Stable across runs and platforms. */
const fnv1a = (text: string): string => {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(16).padStart(8, '0')
}

/**
 * Groups the same error: the type plus its top three frames, with the bundler's content hash
 * removed. The same defect in the same release gets the same fingerprint on every phone.
 */
export const fingerprint = (type: string, frames: readonly string[]): string =>
  fnv1a([type, ...frames.slice(0, 3).map(withoutHash)].join('\n'))

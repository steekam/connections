/** Records holding bytes, as bytes: JSON with byte arrays written as base64. */
const BYTES = '$bytes'

export const encodeRecord = (value: unknown): Uint8Array =>
  new TextEncoder().encode(
    JSON.stringify(value, (_key, item: unknown) => {
      if (!(item instanceof Uint8Array)) return item
      let binary = ''
      for (const byte of item) binary += String.fromCharCode(byte)
      return { [BYTES]: btoa(binary) }
    }),
  )

export const decodeRecord = <T>(bytes: Uint8Array): T =>
  JSON.parse(new TextDecoder().decode(bytes), (_key, item: unknown) =>
    typeof item === 'object' && item !== null && BYTES in item
      ? Uint8Array.from(atob((item as Record<string, string>)[BYTES]!), (c) => c.charCodeAt(0))
      : item,
  ) as T

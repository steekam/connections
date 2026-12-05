/**
 * Turns `file:line:column` positions in a built script into the source file, line and name, using
 * the script's source map. The maps are published with the app (the repository is public), so
 * anyone can resolve a report. Source map v3, no dependencies.
 */

export interface SourceMap {
  readonly sources: readonly string[]
  readonly names?: readonly string[]
  readonly mappings: string
}

const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const values = new Map([...chars].map((c, i) => [c, i]))

const decodeSegment = (segment: string): number[] => {
  const out: number[] = []
  let shift = 0
  let value = 0
  for (const char of segment) {
    const digit = values.get(char)
    if (digit === undefined) throw new Error('bad mapping')
    value += (digit & 31) << shift
    if (digit & 32) shift += 5
    else {
      out.push(value & 1 ? -(value >> 1) : value >> 1)
      shift = 0
      value = 0
    }
  }
  return out
}

export interface Original {
  readonly source: string
  readonly line: number
  readonly column: number
  readonly name?: string
}

/** Positions are 1-based lines and 0-based columns in the bundle, as stack traces print them. */
export const originalPosition = (
  map: SourceMap,
  line: number,
  column: number,
): Original | undefined => {
  const rows = map.mappings.split(';')
  const row = rows[line - 1]
  if (row === undefined) return undefined
  let source = 0
  let srcLine = 0
  let srcColumn = 0
  let name = 0
  // Source, line, column and name carry over from earlier lines.
  for (let i = 0; i < line - 1; i++) {
    for (const segment of rows[i]!.split(',')) {
      if (!segment) continue
      const f = decodeSegment(segment)
      if (f.length >= 4) {
        source += f[1]!
        srcLine += f[2]!
        srcColumn += f[3]!
        if (f.length >= 5) name += f[4]!
      }
    }
  }
  let generated = 0
  let best: Original | undefined
  for (const segment of row.split(',')) {
    if (!segment) continue
    const f = decodeSegment(segment)
    generated += f[0]!
    if (f.length < 4) continue
    source += f[1]!
    srcLine += f[2]!
    srcColumn += f[3]!
    if (f.length >= 5) name += f[4]!
    if (generated > column) break
    best = {
      source: map.sources[source] ?? '',
      line: srcLine + 1,
      column: srcColumn,
      ...(f.length >= 5 && map.names?.[name] ? { name: map.names[name] } : {}),
    }
  }
  return best
}

/** `src/screens/family.tsx:12:5 (loadTree)` for each frame whose map is known. */
export const resolveFrames = (
  frames: readonly string[],
  mapFor: (file: string) => SourceMap | undefined,
): string[] =>
  frames.map((frame) => {
    const match = /^(.+\.js):(\d+):(\d+)$/.exec(frame)
    if (!match) return frame
    const map = mapFor(match[1]!)
    const at = map && originalPosition(map, Number(match[2]), Number(match[3]))
    if (!at) return frame
    const source = at.source.replace(/^(\.\.\/)+/, '')
    return `${source}:${at.line}:${at.column}${at.name ? ` (${at.name})` : ''}`
  })

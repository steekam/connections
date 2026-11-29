import { setTrustedTypesPolicy } from '@solidjs/web'
// Vite gives the built worker's address; the import rule cannot see that default export.
// oxlint-disable-next-line import/default
import layoutWorker from '../chart/layout.worker?worker&url'
// oxlint-disable-next-line import/default
import finderWorker from '../finder/finder.worker?worker&url'

// The returned values are TrustedHTML and TrustedScriptURL; TypeScript's DOM types lack both.
type Policy = {
  createHTML: (html: string) => string
  createScriptURL: (url: string) => string
}

const { trustedTypes } = globalThis as {
  trustedTypes?: { createPolicy: (name: string, rules: Policy) => Policy }
}

// The CSP requires Trusted Types and names this policy (apps/api/src/http/security-headers.ts).
// Nothing else holds a reference to it: Solid uses it for its compiled templates, and it signs
// only the three worker scripts below.
const SCRIPTS = ['/sw.js', layoutWorker, finderWorker]

const policy = trustedTypes?.createPolicy('tawi', {
  createHTML: (html) => html,
  createScriptURL: (url) => {
    if (!SCRIPTS.includes(url)) throw new TypeError(`Refused script URL: ${url}`)
    return url
  },
})

if (policy) setTrustedTypesPolicy(policy)

export const serviceWorkerUrl = (): string => policy?.createScriptURL('/sw.js') ?? '/sw.js'

/** The tree view's layout worker. */
export const layoutWorkerUrl = (): string => policy?.createScriptURL(layoutWorker) ?? layoutWorker

/** Search and the relationship finder. */
export const finderWorkerUrl = (): string => policy?.createScriptURL(finderWorker) ?? finderWorker

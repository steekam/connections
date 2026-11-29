import { setTrustedTypesPolicy } from '@solidjs/web'

// The returned values are TrustedHTML and TrustedScriptURL; TypeScript's DOM types lack both.
type Policy = {
  createHTML: (html: string) => string
  createScriptURL: (url: string) => string
}

const { trustedTypes } = globalThis as {
  trustedTypes?: { createPolicy: (name: string, rules: Policy) => Policy }
}

// The CSP requires Trusted Types and names this policy (apps/api/src/http/security-headers.ts).
// Nothing else holds a reference to it: Solid uses it for its compiled templates only.
const policy = trustedTypes?.createPolicy('tawi', {
  createHTML: (html) => html,
  createScriptURL: (url) => {
    if (url !== '/sw.js') throw new TypeError(`Refused script URL: ${url}`)
    return url
  },
})

if (policy) setTrustedTypesPolicy(policy)

export const serviceWorkerUrl = (): string => policy?.createScriptURL('/sw.js') ?? '/sw.js'

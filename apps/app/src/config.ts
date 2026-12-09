// Set by vite.config.ts. Unit tests run without it.
declare const __TRUSTED_RECOVERY__: boolean | undefined

/**
 * Trusted-relative recovery (docs/product/spec-gap-audit.md): off for the first release. The code,
 * the API routes and their tests stay. `TAWI_TRUSTED_RECOVERY=1 vite build` turns it on.
 */
export const TRUSTED_RECOVERY = typeof __TRUSTED_RECOVERY__ === 'boolean' && __TRUSTED_RECOVERY__

declare const __ASK_THEIR_SIDE__: boolean | undefined

/**
 * "Ask for their side": a link a relative answers with no account. Off until cancelling, expiry and
 * rate limits are in place. `TAWI_ASK_THEIR_SIDE=1 vite build` turns it on.
 */
export const ASK_THEIR_SIDE = typeof __ASK_THEIR_SIDE__ === 'boolean' && __ASK_THEIR_SIDE__

// Set by vite.config.ts. Unit tests run without it.
declare const __TRUSTED_RECOVERY__: boolean | undefined

/**
 * Trusted-relative recovery (docs/product/spec-gap-audit.md): off for the first release. The code,
 * the API routes and their tests stay. `TAWI_TRUSTED_RECOVERY=1 vite build` turns it on.
 */
export const TRUSTED_RECOVERY = typeof __TRUSTED_RECOVERY__ === 'boolean' && __TRUSTED_RECOVERY__

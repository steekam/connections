// Set by vite.config.ts. Unit tests run without them.
declare const __APP_VERSION__: string | undefined
declare const __APP_BUILD__: string | undefined
declare const __SUPPORT_EMAIL__: string | undefined

export const appVersion = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0'
export const appBuild = typeof __APP_BUILD__ === 'string' ? __APP_BUILD__ : 'dev'
/** Where a message goes when the app cannot send it itself. */
export const supportEmail = typeof __SUPPORT_EMAIL__ === 'string' ? __SUPPORT_EMAIL__ : ''

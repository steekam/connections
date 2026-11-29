/**
 * The technical details sent with feedback. Only the app, the browser and this phone's settings
 * are read here: never the family, the account or an address.
 */
import type { FeedbackContext } from '@tawi/api-contract'
import { isInstalled } from '../pwa/install'
import { saveStatus } from '../state/save-status'
import { settings } from '../state/settings'
import { appBuild, appVersion } from './build'
import { lastScreen } from './screen-name'
import { recentErrorCodes } from './telemetry'

// Order matters: most browsers also claim to be Chrome or Safari.
const browsers = [
  ['Edge', /(?:Edg|EdgA|EdgiOS)\/(\d+)/],
  ['Opera', /(?:OPR|OPiOS)\/(\d+)/],
  ['Samsung Internet', /SamsungBrowser\/(\d+)/],
  ['Firefox', /(?:Firefox|FxiOS)\/(\d+)/],
  ['Chrome', /(?:Chrome|CriOS)\/(\d+)/],
  ['Safari', /Version\/(\d+).*Safari/],
] as const

const systems = [
  ['Android', /Android (\d+(?:\.\d+)?)?/],
  ['iOS', /(?:iPhone|iPad|iPod).*? OS (\d+(?:_\d+)?)/],
  ['Windows', /Windows/],
  ['macOS', /Mac OS X/],
  ['Linux', /Linux/],
] as const

const named = (table: ReadonlyArray<readonly [string, RegExp]>, userAgent: string): string => {
  for (const [name, pattern] of table) {
    const match = pattern.exec(userAgent)
    if (match) return match[1] ? `${name} ${match[1].replace('_', '.')}` : name
  }
  return 'Other'
}

const megabytes = (bytes: number) => Math.round(bytes / 1_000_000)

export const collectContext = async (): Promise<FeedbackContext> => {
  const estimate = await navigator.storage?.estimate?.().catch(() => undefined)
  const language = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8}){0,3}$/.test(navigator.language)
    ? navigator.language
    : 'unknown'
  return {
    appVersion,
    build: appBuild,
    browser: named(browsers, navigator.userAgent),
    os: named(systems, navigator.userAgent),
    display: isInstalled() ? 'installed' : 'browser',
    screen: lastScreen(),
    online: navigator.onLine,
    sync: saveStatus() === 'everywhere' ? 'everywhere' : 'phone',
    errorCodes: recentErrorCodes(),
    ...(estimate?.usage === undefined ? {} : { storageUsedMb: megabytes(estimate.usage) }),
    ...(estimate?.quota === undefined ? {} : { storageQuotaMb: megabytes(estimate.quota) }),
    textSize: settings().textSize,
    language,
    time: new Date().toISOString(),
  }
}

const textSizes = { base: 'Normal', bigger: 'Bigger', biggest: 'Biggest' } as const

/** The same details in plain words, for the person to read before sending. */
export const contextLines = (context: FeedbackContext): [label: string, value: string][] => [
  ['App version', `${context.appVersion} (${context.build})`],
  ['Browser', context.browser],
  ['Phone system', context.os],
  ['Opened as', context.display === 'installed' ? 'Installed app' : 'In the browser'],
  ['Screen you were on', context.screen],
  ['Internet', context.online ? 'Connected' : 'Not connected'],
  [
    'Your family is saved',
    context.sync === 'everywhere' ? 'On this phone and online' : 'On this phone only',
  ],
  ['Recent error codes', context.errorCodes.join(', ') || 'None'],
  [
    'Storage used',
    context.storageUsedMb === undefined
      ? 'Unknown'
      : `${context.storageUsedMb} MB of ${context.storageQuotaMb ?? '?'} MB`,
  ],
  ['Writing size', textSizes[context.textSize]],
  ['Language', context.language],
  ['Time', context.time],
]

// Security headers for the app origin (docs/delivery/deployment.md). The Worker
// sets them on every response it makes; `apps/app/public/_headers` sets the same
// values on static assets, which never reach the Worker. A test keeps the two equal.

export const contentSecurityPolicy = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self'",
  "img-src 'self' blob: data:",
  "font-src 'self'",
  // CSP Level 3 'self' also matches wss: on the same host, so one value works in every environment.
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "media-src 'self' blob:",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "base-uri 'none'",
  "object-src 'none'",
  'upgrade-insecure-requests',
  "require-trusted-types-for 'script'",
  'trusted-types default tawi dompurify react-pdf',
].join('; ')

export const securityHeaders: Readonly<Record<string, string>> = {
  'Content-Security-Policy': contentSecurityPolicy,
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'Permissions-Policy':
    'camera=(self), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
}

const revalidate = 'public, max-age=0, must-revalidate'

// Scripts, styles and pictures in the app build. Every other path serves index.html.
const notHtml = [
  '/assets/*',
  '/boot.js',
  '/favicon.svg',
  '/icons/*',
  '/manifest.webmanifest',
  '/sw.js*',
]

/**
 * The `_headers` file for Workers Static Assets. `no-transform` stops Cloudflare injecting its
 * scripts into the page (brief 39). It also stops compression, so it is taken off every other file.
 */
export const renderHeadersFile = (): string =>
  [
    '# Copy of apps/api/src/http/security-headers.ts. apps/api/test/node/headers-file.test.ts fails if they differ.',
    '/*',
    ...Object.entries(securityHeaders).map(([name, value]) => `  ${name}: ${value}`),
    `  Cache-Control: ${revalidate}, no-transform`,
    ...notHtml.flatMap((path) => [path, '  ! Cache-Control', `  Cache-Control: ${revalidate}`]),
    '',
  ].join('\n')

/**
 * Returns `response` with the security headers set. API responses are never cached.
 * A 101 WebSocket upgrade is returned untouched: copying it would drop the socket.
 */
export const withSecurityHeaders = (
  response: Response,
  options: { readonly api: boolean },
): Response => {
  if (response.status === 101) return response
  const copy = new Response(response.body, response)
  for (const [name, value] of Object.entries(securityHeaders)) copy.headers.set(name, value)
  if (options.api) copy.headers.set('Cache-Control', 'no-store')
  return copy
}

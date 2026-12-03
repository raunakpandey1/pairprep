import { NextResponse, type NextRequest } from 'next/server'

/**
 * Give every page a fresh nonce and a strict Content Security Policy.
 * Scripts must carry the nonce (Next.js adds it to its own), and scripts they
 * load inherit trust through 'strict-dynamic'. Monaco injects style elements
 * at runtime, so styles allow inline; they cannot execute code.
 */
export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64')
  const development = process.env.NODE_ENV === 'development'
  const socketOrigin = websocketOrigin()
  const policy = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${development ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self'${socketOrigin ? ` ${socketOrigin}` : ''}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    // Only meaningful on HTTPS; on a plain-HTTP local build it would break
    // requests to the local API.
    ...(request.nextUrl.protocol === 'https:' ? ['upgrade-insecure-requests'] : []),
  ].join('; ')

  const requestHeaders = new Headers(request.headers)
  requestHeaders.set('x-nonce', nonce)
  requestHeaders.set('Content-Security-Policy', policy)
  const response = NextResponse.next({ request: { headers: requestHeaders } })
  response.headers.set('Content-Security-Policy', policy)
  return response
}

/** The live-editing origin, which may differ from the page origin. */
function websocketOrigin(): string | null {
  const configured = process.env.NEXT_PUBLIC_PAIRPREP_WS ?? 'ws://127.0.0.1:3001'
  try {
    const url = new URL(configured)
    return url.protocol === 'ws:' || url.protocol === 'wss:' ? url.origin : null
  } catch {
    return null
  }
}

export const config = {
  matcher: [
    {
      source: '/((?!api|_next/static|_next/image|monaco|favicon.ico|icon.svg).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
}

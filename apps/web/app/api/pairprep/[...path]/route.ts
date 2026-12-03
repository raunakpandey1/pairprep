// Forwards browser API calls to the Rust API. The browser only ever talks to
// this origin, so the session cookie never leaves it. In hosted mode the API
// accepts REST calls only when they carry the shared proxy secret, and it
// trusts the client IP this route forwards for per-visitor rate limits.

const requestHeaders = ['content-type', 'cookie', 'origin', 'user-agent', 'x-pairprep-room-ticket']
const responseHeaders = ['content-type', 'retry-after']
/** Matches the API's own body limit; larger requests are refused here. */
const MAX_BODY = 64 * 1024

type RouteContext = { params: Promise<{ path: string[] }> }

function clientIp(request: Request): string | null {
  // Vercel sets x-real-ip to the connecting client and overwrites any value
  // the client sent. Elsewhere, take the first x-forwarded-for entry.
  const candidate = request.headers.get('x-real-ip')
    ?? request.headers.get('x-forwarded-for')?.split(',')[0]
  const value = candidate?.trim()
  return value && /^[0-9a-fA-F:.]{2,45}$/.test(value) ? value : null
}

async function proxy(request: Request, context: RouteContext) {
  const { path } = await context.params
  if (path.some(segment => !segment || segment === '.' || segment === '..' || /[/\\]/.test(segment))) {
    return Response.json({ error: 'Invalid API path.' }, { status: 400 })
  }
  const declared = Number(request.headers.get('content-length') ?? 0)
  if (declared > MAX_BODY) return Response.json({ error: 'The request is too large.' }, { status: 413 })
  const body = request.method === 'POST' ? await request.arrayBuffer() : undefined
  if (body && body.byteLength > MAX_BODY) return Response.json({ error: 'The request is too large.' }, { status: 413 })

  const upstreamBase = process.env.PAIRPREP_API_ORIGIN ?? 'http://127.0.0.1:3001'
  const upstreamUrl = new URL('/' + path.map(encodeURIComponent).join('/'), upstreamBase)
  upstreamUrl.search = new URL(request.url).search
  const headers = new Headers()
  for (const key of requestHeaders) {
    const value = request.headers.get(key)
    if (value !== null) headers.set(key, value)
  }
  const secret = process.env.PAIRPREP_PROXY_SECRET
  if (secret) {
    headers.set('x-pairprep-proxy-token', secret)
    const ip = clientIp(request)
    if (ip) headers.set('x-pairprep-client-ip', ip)
  }
  try {
    const upstream = await fetch(upstreamUrl, {
      method: request.method,
      headers,
      body,
      cache: 'no-store',
      redirect: 'manual',
      signal: AbortSignal.timeout(15_000),
    })
    const forwarded = new Headers({ 'Cache-Control': 'no-store' })
    for (const key of responseHeaders) {
      const value = upstream.headers.get(key)
      if (value !== null) forwarded.set(key, value)
    }
    for (const cookie of upstream.headers.getSetCookie()) forwarded.append('Set-Cookie', cookie)
    return new Response(upstream.body, { status: upstream.status, headers: forwarded })
  } catch {
    return Response.json({ error: 'PairPrep could not reach its API.' }, {
      status: 502,
      headers: { 'Cache-Control': 'no-store' },
    })
  }
}

export const GET = proxy
export const POST = proxy

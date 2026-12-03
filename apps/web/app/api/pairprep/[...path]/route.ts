const requestHeaders = ['content-type', 'cookie', 'origin', 'x-pairprep-room-ticket']
const responseHeaders = ['content-type']

type RouteContext = { params: Promise<{ path: string[] }> }

async function proxy(request: Request, context: RouteContext) {
  const { path } = await context.params
  if (path.some(segment => !segment || segment === '.' || segment === '..' || /[/\\]/.test(segment))) {
    return Response.json({ error: 'Invalid API path.' }, { status: 400 })
  }
  const upstreamBase = process.env.PAIRPREP_API_ORIGIN ?? 'http://127.0.0.1:3001'
  const upstreamUrl = new URL('/' + path.map(encodeURIComponent).join('/'), upstreamBase)
  upstreamUrl.search = new URL(request.url).search
  const headers = new Headers()
  for (const key of requestHeaders) {
    const value = request.headers.get(key)
    if (value !== null) headers.set(key, value)
  }
  try {
    const upstream = await fetch(upstreamUrl, {
      method: request.method,
      headers,
      body: request.method === 'POST' ? await request.arrayBuffer() : undefined,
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

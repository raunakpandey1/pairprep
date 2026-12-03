// New rooms use one plain-text editor. The other draft names remain so
// interviews recorded before that change still open in reports and replays.
export type Language = 'plain' | 'cpp' | 'java' | 'python'
export const languages: Record<Language, { label: string }> = {
  plain: { label: 'Plain text' },
  cpp: { label: 'C++' },
  java: { label: 'Java' },
  python: { label: 'Python' },
}

export type RoomState = {
  id: string
  retryOf: string | null
  guestName: string | null
  admitted: boolean
  coedit: boolean
  language: Language
  questionTitle: string
  questionBody: string
  questionUrl: string
  problemId: string
  joinCode: string | null
  startedAt: number | null
  endedAt: number | null
}
export type Access = { ticket: string; role: 'interviewer' | 'candidate'; endedAt?: number | null }
export type Account = { username: string; createdAt: number }
export type Summary = {
  id: string
  questionTitle: string
  problemId: string
  startedAt: number | null
  endedAt: number | null
  retryOf: string | null
  role: Access['role']
}
export type Report = {
  room: RoomState
  drafts: Partial<Record<Language, string>>
  feedback: string
  expired: boolean
  expiresAt: number | null
  canClaim: boolean
  canRetry: boolean
}
export type Profile = {
  account: Account
  stats: { asInterviewer: number; asCandidate: number; practiceAttempts: number }
}
export type Device = { id: string; device: string; createdAt: number; lastSeenAt: number; current: boolean }

type ApiOptions = { waitForBackend?: boolean; signal?: AbortSignal }

export async function api<T>(path: string, input?: unknown, options: ApiOptions = {}): Promise<T> {
  const destination = new URL(path, 'http://pairprep.local')
  const headers = new Headers()
  const ticket = destination.searchParams.get('ticket')
  if (ticket) {
    destination.searchParams.delete('ticket')
    headers.set('X-PairPrep-Room-Ticket', ticket)
  }
  if (input !== undefined) headers.set('Content-Type', 'application/json')
  const url = `/api/pairprep${destination.pathname}${destination.search}`
  const request: RequestInit = {
    method: input === undefined ? 'GET' : 'POST',
    headers,
    body: input === undefined ? undefined : JSON.stringify(input),
    cache: 'no-store',
    signal: options.signal,
  }
  const deadline = Date.now() + 75_000
  let response = await fetch(url, request)
  // Render may serve a loading page or return a gateway error until the API is ready.
  // Retry only reads so a delayed response never repeats a form submission.
  if (options.waitForBackend && request.method === 'GET') {
    while (Date.now() < deadline && backendUnavailable(response)) {
      await response.body?.cancel()
      await new Promise(resolve => setTimeout(resolve, 2_000))
      response = await fetch(url, request)
    }
  }
  if (response.ok && backendUnavailable(response)) {
    throw new Error('PairPrep could not reach the server. Try again shortly.')
  }
  if (!response.ok) {
    const problem = await response.json().catch(() => ({}))
    throw new ApiError(response.status, problem.error ?? 'PairPrep could not reach the server.')
  }
  return response.status === 204 ? undefined as T : response.json()
}

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
  }
}

function backendUnavailable(response: Response) {
  return [502, 503, 504].includes(response.status)
    || (response.ok && response.headers.get('content-type')?.includes('text/html') === true)
}

export function remember(id: string, access: Access) {
  sessionStorage.setItem(`pairprep-access:${id}`, JSON.stringify(access))
}

export function previousAccess(id: string): Access | null {
  const value = sessionStorage.getItem(`pairprep-access:${id}`)
  return value ? JSON.parse(value) : null
}

export type Language = 'plain' | 'cpp' | 'java' | 'python'
export const languages: Record<Language, { label: string; file: string; mode: string }> = {
  plain: { label: 'Plain Text', file: 'notes.txt', mode: 'plaintext' },
  cpp: { label: 'C++', file: 'main.cpp', mode: 'cpp' },
  java: { label: 'Java', file: 'Main.java', mode: 'java' },
  python: { label: 'Python', file: 'main.py', mode: 'python' },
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
  startedAt: number | null
  endedAt: number | null
}
export type Access = { ticket: string; role: 'interviewer' | 'candidate'; endedAt?: number | null }
export type Account = { username: string }
export type Summary = {
  id: string
  questionTitle: string
  endedAt: number | null
  retryOf: string | null
  role: Access['role']
}
export type CodeRun = {
  id: string
  participantRole: string
  language: Exclude<Language, 'plain'>
  runtime: string
  sourceSha256: string
  source: string
  stdin: string
  stdout: string
  stderr: string
  status: string
  exitCode: number | null
  durationMs: number | null
  createdAt: number
}
export type RunHistory = { enabled: boolean; runs: CodeRun[] }
export type Report = {
  room: RoomState
  drafts: Partial<Record<Language, string>>
  feedback: string
  runs: CodeRun[]
  expired: boolean
  expiresAt: number | null
  canClaim: boolean
  canRetry: boolean
}

export async function api<T>(path: string, input?: unknown): Promise<T> {
  const destination = new URL(path, 'http://pairprep.local')
  const headers = new Headers()
  const ticket = destination.searchParams.get('ticket')
  if (ticket) {
    destination.searchParams.delete('ticket')
    headers.set('X-PairPrep-Room-Ticket', ticket)
  }
  if (input !== undefined) headers.set('Content-Type', 'application/json')
  const response = await fetch(`/api/pairprep${destination.pathname}${destination.search}`, {
    method: input === undefined ? 'GET' : 'POST',
    headers,
    body: input === undefined ? undefined : JSON.stringify(input),
    cache: 'no-store',
  })
  if (!response.ok) {
    const problem = await response.json().catch(() => ({}))
    throw new Error(problem.error ?? 'PairPrep could not reach the server.')
  }
  return response.status === 204 ? undefined as T : response.json()
}

export function remember(id: string, access: Access) {
  sessionStorage.setItem(`pairprep-access:${id}`, JSON.stringify(access))
}

export function previousAccess(id: string): Access | null {
  const value = sessionStorage.getItem(`pairprep-access:${id}`)
  return value ? JSON.parse(value) : null
}

import { Access, api, remember } from './api'

/** Create a room as the current visitor and remember its host ticket. */
export async function createRoom(): Promise<string> {
  const room = await api<Access & { id: string }>('/rooms', {})
  remember(room.id, room)
  return room.id
}

/** Turn a typed join code into a room ID. */
export async function resolveJoinCode(code: string): Promise<string> {
  const cleaned = code.replace(/[\s-]/g, '').toUpperCase()
  const { id } = await api<{ id: string }>(`/join-codes/${encodeURIComponent(cleaned)}`)
  return id
}

export function formatCode(code: string): string {
  return code.length === 6 ? `${code.slice(0, 3)}-${code.slice(3)}` : code
}

export function formatDate(seconds: number | null): string {
  if (!seconds) return ''
  return new Date(seconds * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

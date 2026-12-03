'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import AuthForm from '@/components/auth'
import Brand from '@/components/brand'
import { Access, Account, Summary, api, remember } from '@/lib/api'

export default function Home() {
  const router = useRouter()
  const [user, setUser] = useState<Account | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [rooms, setRooms] = useState<Summary[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api<{ account: Account | null }>('/me').then(result => setUser(result.account))
      .catch(cause => setError(cause.message)).finally(() => setLoaded(true))
  }, [])

  useEffect(() => {
    if (user) api<{ rooms: Summary[] }>('/rooms').then(result => setRooms(result.rooms)).catch(cause => setError(cause.message))
  }, [user])

  async function create() {
    setBusy(true)
    setError('')
    try {
      const room = await api<Access & { id: string }>('/rooms', {})
      remember(room.id, room)
      router.push(`/rooms/${room.id}`)
    } catch (cause) {
      setError((cause as Error).message)
      setBusy(false)
    }
  }

  async function logout() {
    try {
      await api('/logout', {})
      for (const key of Object.keys(sessionStorage)) if (key.startsWith('pairprep-access:')) sessionStorage.removeItem(key)
      setUser(null)
      setRooms([])
    } catch (cause) {
      setError((cause as Error).message)
    }
  }

  return <>
    <header className="topbar"><Brand /><div className="header-actions">
      {user && <><span className="muted">{user.username}</span><button className="secondary" onClick={logout}>Sign out</button></>}
    </div></header>
    <main className="home">
      <section className="home-hero">
        <h1>{user ? 'Practice rooms' : <>Practice coding<br />interviews together.</>}</h1>
        <p>{user ? 'Create a room and share the link with your practice partner.' : 'Bring a partner, work through a problem in the same editor, and review the interview afterward.'}</p>
        {user && <button className="primary" onClick={create} disabled={busy}>{busy ? 'Creating…' : 'Create practice room'}</button>}
      </section>
      {error && <p className="error" role="alert">{error}</p>}
      {loaded && !user && <div className="sign-in card"><AuthForm onAccount={setUser} /></div>}
      {user && <section className="card history">
        <h2>Session history</h2>
        {!rooms.length && <p className="muted">Your practice sessions will appear here.</p>}
        {rooms.map(room => <Link href={`/rooms/${room.id}`} className="history-row" key={room.id}>
          <span>{room.questionTitle || 'Practice interview'} <small>{room.retryOf ? 'Practice attempt' : room.role}</small></span>
          <span>{room.endedAt ? new Date(room.endedAt * 1000).toLocaleDateString() : 'Open room'} →</span>
        </Link>)}
      </section>}
    </main>
  </>
}

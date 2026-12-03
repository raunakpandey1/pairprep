'use client'

import { useEffect, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useAccount } from '@/lib/account'
import { createRoom, formatDate } from '@/lib/rooms'
import JoinCodeForm from './join-code'
import { PlusIcon, SidebarIcon } from './icons'

const STORAGE_KEY = 'pairprep-sidebar'

/** Signed-in pages: a collapsible sidebar with quick actions and history. */
export default function AppShell({ children }: { children: ReactNode }) {
  const router = useRouter()
  const pathname = usePathname()
  const { history, refreshHistory } = useAccount()
  const [open, setOpen] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  // Sessions change while the app is open (a room was just created or
  // ended), so reload the list each time a signed-in page opens.
  useEffect(() => { void refreshHistory() }, [refreshHistory, pathname])

  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY)
    setOpen(saved ? saved === 'open' : window.matchMedia('(min-width: 900px)').matches)
  }, [])

  function toggle() {
    const next = !open
    setOpen(next)
    localStorage.setItem(STORAGE_KEY, next ? 'open' : 'closed')
  }

  async function newRoom() {
    setBusy(true)
    setError('')
    try {
      router.push(`/rooms/${await createRoom()}`)
    } catch (cause) {
      setError((cause as Error).message)
      setBusy(false)
    }
  }

  return <div className="shell" data-sidebar={open ? 'open' : 'closed'}>
    <button className="icon-button sidebar-toggle" onClick={toggle} aria-expanded={open} aria-controls="sidebar"
      aria-label={open ? 'Hide sidebar' : 'Show sidebar'} title={open ? 'Hide sidebar' : 'Show sidebar'}><SidebarIcon /></button>
    <aside id="sidebar" className="sidebar" hidden={!open}>
      <button className="primary wide" onClick={newRoom} disabled={busy}><PlusIcon />{busy ? 'Creating…' : 'New interview room'}</button>
      {error && <p className="error small" role="alert">{error}</p>}
      <div className="sidebar-section">
        <h2 className="eyebrow">Join with code</h2>
        <JoinCodeForm compact />
      </div>
      <nav className="sidebar-section history-nav" aria-labelledby="sidebar-history">
        <h2 className="eyebrow" id="sidebar-history">Session history</h2>
        {history === undefined && <p className="muted small">Loading…</p>}
        {history?.length === 0 && <p className="muted small">Your interviews will appear here.</p>}
        <ul>
          {history?.slice(0, 12).map(room => <li key={room.id}>
            <Link href={`/rooms/${room.id}`} className="history-link" aria-current={pathname === `/rooms/${room.id}` ? 'page' : undefined}>
              <span className="history-title">{room.questionTitle || 'Untitled interview'}</span>
              <span className="history-meta">
                <span className={`tag ${room.retryOf ? 'practice' : room.role}`}>{room.retryOf ? 'Practice' : room.role === 'interviewer' ? 'Interviewer' : 'Candidate'}</span>
                {room.endedAt ? formatDate(room.endedAt) : <span className="live-dot">Open</span>}
              </span>
            </Link>
          </li>)}
        </ul>
        {history && history.length > 0 && <Link className="text-link small" href="/profile#history">View all sessions</Link>}
      </nav>
    </aside>
    <div className="shell-main">{children}</div>
  </div>
}

'use client'

import dynamic from 'next/dynamic'
import Link from 'next/link'
import { FormEvent, useEffect, useMemo, useState } from 'react'
import Topbar from './topbar'
import Invite from './invite'
import Split from './split'
import Questions, { type Question } from './questions'
import SessionReport from './report'
import { Access, RoomState, api, previousAccess, remember } from '@/lib/api'
import { Collaboration, ConnectionStatus, connectRoom } from '@/lib/collaboration'

const SharedEditor = dynamic(() => import('./editor'), { ssr: false })

const statusText: Record<ConnectionStatus, string> = {
  Connecting: 'Connecting', Reconnecting: 'Reconnecting', Waiting: 'Waiting',
  Saving: 'Saving', Saved: 'Saved', Live: 'Live', Closed: 'Closed',
}

export default function RoomPage({ id }: { id: string }) {
  const [access, setAccess] = useState<Access | null>()
  const [collaboration, setCollaboration] = useState<Collaboration>()
  const [room, setRoom] = useState<RoomState>()
  const [admissionPending, setAdmissionPending] = useState(false)
  const [closedBeforeAdmission, setClosedBeforeAdmission] = useState(false)
  const [status, setStatus] = useState<ConnectionStatus>('Connecting')
  const [error, setError] = useState('')
  const [unavailable, setUnavailable] = useState('')
  const [joining, setJoining] = useState(false)
  const [clock, setClock] = useState(0)
  const [confirmEnd, setConfirmEnd] = useState(false)

  const path = useMemo(() => `/rooms/${encodeURIComponent(id)}`, [id])
  const host = access?.role === 'interviewer'
  const practice = Boolean(room?.retryOf)

  useEffect(() => {
    const controller = new AbortController()
    const existing = previousAccess(id)
    const query = existing ? `?ticket=${encodeURIComponent(existing.ticket)}` : ''
    api<Access>(`${path}/access${query}`, undefined, { waitForBackend: true, signal: controller.signal }).then(value => {
      if (!controller.signal.aborted) { remember(id, value); setAccess(value) }
    }).catch(cause => {
      if (controller.signal.aborted) return
      if (existing) setUnavailable(cause.message)
      else setAccess(null)
    })
    return () => controller.abort()
  }, [id, path])

  useEffect(() => {
    if (access && !access.endedAt) return connectRoom(id, access, {
      onDocument: setCollaboration,
      onRoom: value => { setAdmissionPending(false); setRoom(value) },
      onWaiting: ended => { setAdmissionPending(true); setClosedBeforeAdmission(ended) },
      onStatus: setStatus,
    })
  }, [access, id])

  useEffect(() => {
    if (!room?.startedAt || room.endedAt) return
    const update = () => setClock(Math.max(0, Math.floor(Date.now() / 1000) - room.startedAt!))
    update()
    const timer = setInterval(update, 1000)
    return () => clearInterval(timer)
  }, [room?.startedAt, room?.endedAt])

  async function join(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setJoining(true)
    const name = new FormData(event.currentTarget).get('name')
    try {
      const value = await api<Access>(`${path}/join`, { name })
      remember(id, value)
      setAccess(value)
    } catch (cause) {
      setError((cause as Error).message)
    } finally { setJoining(false) }
  }

  async function change(action: string, details: Record<string, unknown> = {}) {
    if (!access) return
    setError('')
    try {
      await api(`${path}/control?ticket=${encodeURIComponent(access.ticket)}`, { action, ...details })
    } catch (cause) {
      setError((cause as Error).message)
    }
  }

  async function questionAction(action: 'question' | 'insertQuestion', question: Question) {
    if (access) await api(`${path}/control?ticket=${encodeURIComponent(access.ticket)}`, { action, ...question })
  }

  if (access && (access.endedAt || room?.endedAt)) return <SessionReport id={id} access={access} />
  const waiting = access?.role === 'candidate' && admissionPending
  const elapsed = `${String(Math.floor(clock / 60)).padStart(2, '0')}:${String(clock % 60).padStart(2, '0')}`
  const live = Boolean(access && room && !waiting)

  return <>
    <Topbar>{live && <>
      <span className="role-pill">{practice ? 'Solo practice' : host ? 'Interviewer' : 'Candidate'}</span>
      <span className="connection" role="status" data-status={status}><i />{statusText[status]}</span>
      {host && !practice && <Invite code={room!.joinCode} />}
    </>}</Topbar>
    {access === null && <main className="entry">
      <form className="card entry-card" onSubmit={join}>
        <h1>Join practice room</h1>
        <p className="muted">Your interviewer will let you in when they’re ready.</p>
        <label>Display name<input name="name" maxLength={40} placeholder="Your name" autoComplete="name" required /></label>
        {error && <p role="alert" className="error">{error}</p>}
        <button className="primary wide" disabled={joining}>{joining ? 'Joining…' : 'Join room'}</button>
      </form>
    </main>}
    {unavailable && <main className="entry"><section className="card entry-card"><h1>Room unavailable</h1><p role="alert">{unavailable}</p><Link className="text-link" href="/">Back to PairPrep</Link></section></main>}
    {access === undefined && !unavailable && <main className="entry"><p className="muted">Opening room…</p></main>}
    {waiting && <main className="entry"><section className="card entry-card waiting-card">
      {!closedBeforeAdmission && <span className="pulse" aria-hidden="true" />}
      <h1>{closedBeforeAdmission ? 'This room closed' : 'Waiting for the interviewer'}</h1>
      <p className="muted">{closedBeforeAdmission ? 'Ask your interviewer for a new invitation.' : 'You’ll enter the room as soon as you’re admitted. Keep this tab open.'}</p>
    </section></main>}
    {access && !room && !waiting && <main className="entry"><p className="muted">Connecting to the room…</p></main>}
    {live && room && <main className="workspace">
      <div className="room-bar">
        <div className="room-title">
          <p className="eyebrow">{practice ? 'Practice attempt' : 'Mock interview'}</p>
          <h1>{room.questionTitle || 'Coding interview'}</h1>
        </div>
        <div className="room-actions">
          {room.retryOf && <Link className="text-link small" href={`/rooms/${room.retryOf}`}>Original interview</Link>}
          <time aria-label="Elapsed time" className="timer" data-running={Boolean(room.startedAt)}>{elapsed}</time>
          {host && !room.startedAt && <button className="secondary" onClick={() => change('start')}>Start timer</button>}
          {host && <button className={confirmEnd ? 'danger' : 'secondary'} onClick={() => {
            if (confirmEnd) void change('end')
            else setConfirmEnd(true)
          }}>{confirmEnd ? (practice ? 'Confirm finish attempt' : 'Confirm end interview') : (practice ? 'Finish attempt' : 'End interview')}</button>}
          {host && confirmEnd && <button className="ghost" onClick={() => setConfirmEnd(false)}>Cancel</button>}
        </div>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {host && !practice && !room.admitted && <div className="waiting-notice" role="status">
        <span><span className="pulse small" aria-hidden="true" />{room.guestName ? `${room.guestName} is waiting to join.` : 'Waiting for a candidate to join. Share the invite code or link.'}</span>
        {room.guestName && <button className="primary" onClick={() => change('admit')}>Admit {room.guestName}</button>}
      </div>}
      <Split storageKey="pairprep-question-width" label="question panel"
        left={<Questions room={room} host={host && !practice} present={question => questionAction('question', question)}
          insert={question => questionAction('insertQuestion', question)} />}
        right={<section className="editor-panel" aria-label="Shared editor">
          <div className="panel-head">
            <span className="panel-title">Shared editor</span>
            {host && !practice && <label className="switch">
              <input type="checkbox" role="switch" checked={room.coedit} aria-describedby="coedit-help"
                onChange={event => change('coedit', { enabled: event.target.checked })} />
              <span className="switch-track" aria-hidden="true" />Co-edit
            </label>}
          </div>
          {collaboration && <SharedEditor collaboration={collaboration}
            readOnly={(host && !room.coedit) || status === 'Connecting'} />}
          <div className="editor-footer" id="coedit-help">
            <span>{host && !practice ? (room.coedit ? 'You and the candidate can both type.' : 'Observe mode: turn on Co-edit to type with the candidate.') : 'Editing enabled'}</span>
            <span>Plain text</span>
          </div>
        </section>} />
    </main>}
  </>
}

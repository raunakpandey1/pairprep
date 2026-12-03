'use client'

import dynamic from 'next/dynamic'
import Link from 'next/link'
import { CSSProperties, FormEvent, useEffect, useMemo, useState } from 'react'
import Brand from './brand'
import Questions, { type Question } from './questions'
import SessionReport from './report'
import ExecutionPanel from './execution'
import { Access, Language, RoomState, api, languages, previousAccess, remember } from '@/lib/api'
import { Collaboration, ConnectionStatus, connectRoom } from '@/lib/collaboration'

const SharedEditor = dynamic(() => import('./editor'), { ssr: false })

export default function RoomPage({ id }: { id: string }) {
  const [access, setAccess] = useState<Access | null>()
  const [collaboration, setCollaboration] = useState<Collaboration>()
  const [room, setRoom] = useState<RoomState>()
  const [admissionPending, setAdmissionPending] = useState(false)
  const [closedBeforeAdmission, setClosedBeforeAdmission] = useState(false)
  const [status, setStatus] = useState<ConnectionStatus>('Connecting')
  const [error, setError] = useState('')
  const [unavailable, setUnavailable] = useState('')
  const [copied, setCopied] = useState(false)
  const [showQuestion, setShowQuestion] = useState(true)
  const [questionWidth, setQuestionWidth] = useState(29)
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

  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(window.location.href)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setError('Copy the room URL from your address bar.')
    }
  }

  async function questionAction(action: 'question' | 'insertQuestion', question: Question) {
    if (access) await api(`${path}/control?ticket=${encodeURIComponent(access.ticket)}`, { action, ...question })
  }

  if (access && (access.endedAt || room?.endedAt)) return <SessionReport id={id} access={access} />
  const waiting = access?.role === 'candidate' && admissionPending
  const language = room?.language ?? 'python'
  const elapsed = `${String(Math.floor(clock / 60)).padStart(2, '0')}:${String(clock % 60).padStart(2, '0')}`
  return <>
    <header className="topbar">
      <Brand />
      <div className="header-actions">{access && <><span className="role-pill">{practice ? 'Solo practice' : host ? 'Interviewer' : 'Candidate'}</span>
        <span className="connection" role="status" data-status={status}><i />{status}</span>
        {host && room && !practice && <button className="secondary" onClick={copyInvite}>{copied ? 'Link copied' : 'Copy invite link'}</button>}
      </>}</div>
    </header>
    {access === null && <main className="entry">
      <form className="card entry-form" onSubmit={join}>
        <h1>Join practice room</h1><p className="muted">Your practice partner will admit you when they’re ready.</p>
        <label>Display name<input name="name" maxLength={40} placeholder="Your name" required /></label>
        {error && <p role="alert" className="error">{error}</p>}
        <button className="primary" disabled={joining}>{joining ? 'Joining…' : 'Join room'}</button>
      </form>
    </main>}
    {unavailable && <main className="entry"><section className="card entry-form"><h1>Room unavailable</h1><p role="alert">{unavailable}</p><Link href="/">Back to PairPrep</Link></section></main>}
    {access === undefined && !unavailable && <main className="entry"><p className="muted">Opening room…</p></main>}
    {waiting && <main className="entry"><section className="card entry-form">
      <h1>{closedBeforeAdmission ? 'This room closed' : 'Waiting for the interviewer'}</h1>
      <p className="muted">{closedBeforeAdmission ? 'Ask your interviewer for a new invitation.' : 'You’ll enter the room as soon as you’re admitted.'}</p>
    </section></main>}
    {access && !room && !waiting && <main className="entry"><p className="muted">Connecting to the room…</p></main>}
    {access && room && !waiting && <main className="workspace">
      <div className="room-heading">
        <div><p className="muted">{practice ? 'Practice attempt' : 'Practice room'}</p><h1>{room.questionTitle || 'Coding interview'}</h1></div>
        <div className="header-actions">
          {room.retryOf && <Link className="source-link" href={`/rooms/${room.retryOf}`}>Original interview</Link>}
          <time aria-label="Elapsed time" className="timer">{elapsed}</time>
          {host && !room.startedAt && <button className="secondary" onClick={() => change('start')}>Start timer</button>}
          {host && <button className={confirmEnd ? 'danger' : 'secondary'} onClick={() => {
            if (confirmEnd) void change('end')
            else setConfirmEnd(true)
          }}>{confirmEnd ? (practice ? 'Confirm finish attempt' : 'Confirm end interview') : (practice ? 'Finish attempt' : 'End interview')}</button>}
          {host && confirmEnd && <button className="text-button" onClick={() => setConfirmEnd(false)}>Cancel</button>}
        </div>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {host && !practice && !room.admitted && <div className="waiting-notice" role="status">
        <span>{room.guestName ? `${room.guestName} is waiting to join.` : 'Waiting for a candidate to join.'}</span>
        {room.guestName && <button className="primary" onClick={() => change('admit')}>Admit {room.guestName}</button>}
      </div>}
      <div className="room-grid" data-question={showQuestion} style={{ '--question-width': `${questionWidth}%` } as CSSProperties}>
        <section className="editor-panel">
          <div className="panel-heading editor-toolbar">
            <span className="file"><span aria-hidden="true">⌘</span> {languages[language].file}</span>
            <div className="header-actions">
              {host && !practice && <label className="toggle"><input type="checkbox" checked={room.coedit} onChange={event => change('coedit', { enabled: event.target.checked })} />Co-edit</label>}
              <select aria-label="Editor language" value={language} disabled={!host} onChange={event => change('language', { language: event.target.value as Language })}>
                {Object.entries(languages).map(([key, info]) => <option key={key} value={key}>{info.label}</option>)}
              </select>
              {!showQuestion && <button className="secondary" onClick={() => setShowQuestion(true)}>Show question</button>}
            </div>
          </div>
          {collaboration && <SharedEditor collaboration={collaboration} language={language}
            readOnly={(host && !room.coedit) || status === 'Connecting'} />}
          <div className="editor-footer"><span>{host && !room.coedit ? 'Observe mode' : 'Editing enabled'}</span><span>{languages[language].label}</span></div>
          <ExecutionPanel id={id} access={access} language={language} collaboration={collaboration} connection={status} />
        </section>
        {showQuestion && <aside className="question-panel">
          <div className="panel-heading"><strong>Question</strong><label className="question-width">Width<input type="range" min={25} max={45} value={questionWidth} onChange={event => setQuestionWidth(Number(event.target.value))} aria-label="Question panel width" /></label><button className="text-button" onClick={() => setShowQuestion(false)}>Hide</button></div>
          <Questions room={room} host={host && !practice} present={question => questionAction('question', question)}
            insert={question => questionAction('insertQuestion', question)} />
        </aside>}
      </div>
    </main>}
  </>
}

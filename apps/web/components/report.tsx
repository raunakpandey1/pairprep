'use client'

import { FormEvent, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import Brand from './brand'
import Replay from './replay'
import AuthForm from './auth'
import { RunArchive } from './execution'
import { Access, Language, Report, api, languages, remember } from '@/lib/api'

export default function SessionReport({ id, access }: { id: string; access: Access }) {
  const router = useRouter()
  const [showReplay, setShowReplay] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const [report, setReport] = useState<Report>()
  const [language, setLanguage] = useState<Language>()
  const [error, setError] = useState('')
  const [claiming, setClaiming] = useState(false)
  const [claimed, setClaimed] = useState(false)
  const ticket = encodeURIComponent(access.ticket)
  const base = `/rooms/${id}`
  const host = access.role === 'interviewer'

  async function refresh() {
    try {
      const value = await api<Report>(`${base}/report?ticket=${ticket}`)
      setReport(value)
      setLanguage(current => current ?? value.room.language)
    } catch (cause) {
      setError((cause as Error).message)
    }
  }

  useEffect(() => {
    void refresh()
  // The report identity is stable for the mounted room.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, ticket])

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const value = new FormData(event.currentTarget).get('feedback')
    try {
      await api(`${base}/control?ticket=${ticket}`, { action: 'feedback', text: value })
      setError('')
      await refresh()
    } catch (cause) { setError((cause as Error).message) }
  }

  async function claim() {
    try {
      await api(`${base}/claim?ticket=${ticket}`, {})
      setClaimed(true)
      setClaiming(false)
      setError('')
      await refresh()
    } catch (cause) { setError((cause as Error).message) }
  }

  async function startRetry() {
    if (retrying) return
    setRetrying(true)
    setError('')
    try {
      const attempt = await api<Access & { id: string }>(`${base}/retry?ticket=${ticket}`, {})
      remember(attempt.id, attempt)
      router.push(`/rooms/${attempt.id}`)
    } catch (cause) {
      setError((cause as Error).message)
      setRetrying(false)
    }
  }

  return <>
    <header className="topbar"><Brand /></header>
    <main className="report">
      <div className="report-head"><div><p className="muted">{report?.room.retryOf ? 'Practice attempt report' : 'Interview report'}</p><h1>{report?.room.questionTitle || 'Practice interview'}</h1></div>
        <div className="header-actions">
          {report?.room.retryOf && <Link className="source-link" href={`/rooms/${report.room.retryOf}`}>Original interview</Link>}
          {report?.canRetry && <button className="primary" onClick={startRetry} disabled={retrying}>Retry question</button>}
          <button className="secondary" onClick={refresh}>Refresh report</button>
        </div></div>
      {error && <p className="error" role="alert">{error}</p>}
      {report && <>
        {report.expiresAt && !report.expired && <p className="muted">This report is available until {new Date(report.expiresAt * 1000).toLocaleString()}.{report.canClaim && ' Keep this session to save it to your account.'}</p>}
        {report.expired && <p className="muted">The guest report expired. This session summary is still available.</p>}
        <div className="report-grid">
          <section className="card report-case">
            <h2>Question</h2>
            <p className="question-body">{report.room.questionBody || report.room.questionTitle || 'No question was presented.'}</p>
            {report.room.questionUrl && <a className="source-link" href={report.room.questionUrl} target="_blank" rel="noreferrer">Open original problem ↗</a>}
          </section>
          {!report.expired && !report.room.retryOf && <section className="card report-case">
            <h2>Feedback</h2>
            <p className="question-body">{report.feedback || 'No feedback has been published yet.'}</p>
            {host && <form className="entry-form" onSubmit={publish}>
              <label>Write feedback<textarea name="feedback" defaultValue={report.feedback} required maxLength={8000} rows={4} /></label>
              <button className="primary">Publish feedback</button>
            </form>}
            {report.canClaim && !claiming && <button className="secondary" onClick={async () => {
              try {
                const result = await api<{ account: unknown }>('/me')
                if (result.account) await claim()
                else setClaiming(true)
              } catch (cause) { setError((cause as Error).message) }
            }}>Keep this session</button>}
            {claiming && <><AuthForm initialSignup onAccount={() => { void claim() }} />
              <button className="text-button" onClick={() => setClaiming(false)}>Cancel</button></>}
            {claimed && <p role="status">Saved to your session history.</p>}
          </section>}
        </div>
        {!report.expired && language && <section className="card report-case">
          <div className="report-head"><h2>Final code</h2>
            <select aria-label="Report language" value={language} onChange={event => setLanguage(event.target.value as Language)}>
              {Object.entries(languages).map(([key, value]) => <option key={key} value={key}>{value.label}</option>)}
            </select>
          </div>
          <pre data-testid="final-code">{report.drafts[language] || 'No code in this draft.'}</pre>
        </section>}
        {!report.expired && <section className="card report-case">
          <div className="report-head">
            <h2>Session replay</h2>
            <button className="secondary" aria-expanded={showReplay} onClick={() => setShowReplay(!showReplay)}>
              {showReplay ? 'Close replay' : 'Open replay'}
            </button>
          </div>
          {showReplay && <Replay base={base} ticket={ticket} initialLanguage={report.room.language} runs={report.runs} />}
        </section>}
        <RunArchive runs={report.runs} />
      </>}
    </main>
  </>
}

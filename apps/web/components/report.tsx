'use client'

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import Topbar from './topbar'
import Replay from './replay'
import AuthForm from './auth'
import { QuestionView } from './questions'
import { Access, Language, Report, api, languages, remember } from '@/lib/api'
import { useAccount } from '@/lib/account'

/** How often an open report checks for new feedback from the interviewer. */
const POLL_MS = 10_000

export default function SessionReport({ id, access }: { id: string; access: Access }) {
  const router = useRouter()
  const { account, setAccount, refreshHistory } = useAccount()
  const [showReplay, setShowReplay] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const [report, setReport] = useState<Report>()
  const [language, setLanguage] = useState<Language>()
  const [error, setError] = useState('')
  const [claiming, setClaiming] = useState(false)
  const [claimed, setClaimed] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const ticket = encodeURIComponent(access.ticket)
  const base = `/rooms/${id}`
  const host = access.role === 'interviewer'

  const load = useCallback(async () => {
    try {
      const value = await api<Report>(`${base}/report?ticket=${ticket}`)
      setReport(value)
      setError('')
    } catch (cause) {
      setError((cause as Error).message)
    }
  }, [base, ticket])

  // Keep the report current without a refresh button: poll while the tab is
  // visible, and check again whenever the reader returns to it.
  useEffect(() => {
    void load()
    const timer = setInterval(() => { if (!document.hidden) void load() }, POLL_MS)
    const onFocus = () => { void load() }
    window.addEventListener('focus', onFocus)
    return () => { clearInterval(timer); window.removeEventListener('focus', onFocus) }
  }, [load])

  // Drafts written in this room; legacy interviews may hold several languages.
  const drafts = useMemo(() => (Object.keys(languages) as Language[])
    .filter(key => report?.drafts[key]?.trim()), [report])
  const shownLanguage: Language = language && drafts.includes(language) ? language : drafts[0] ?? 'plain'

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const value = new FormData(event.currentTarget).get('feedback')
    setPublishing(true)
    try {
      await api(`${base}/control?ticket=${ticket}`, { action: 'feedback', text: value })
      await load()
    } catch (cause) { setError((cause as Error).message) } finally { setPublishing(false) }
  }

  async function claim() {
    try {
      await api(`${base}/claim?ticket=${ticket}`, {})
      setClaimed(true)
      setClaiming(false)
      await Promise.all([load(), refreshHistory()])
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
    <Topbar />
    <main className="report">
      <header className="report-head">
        <div>
          <p className="eyebrow">{report?.room.retryOf ? 'Practice attempt report' : 'Interview report'}</p>
          <h1>{report?.room.questionTitle || 'Practice interview'}</h1>
        </div>
        <div className="room-actions">
          {report?.room.retryOf && <Link className="text-link small" href={`/rooms/${report.room.retryOf}`}>Original interview</Link>}
          {report?.canRetry && <button className="primary" onClick={startRetry} disabled={retrying}>Retry question</button>}
        </div>
      </header>
      {error && <p className="error" role="alert">{error}</p>}
      {report && <>
        {report.expiresAt && !report.expired && <p className="notice">This report is available until {new Date(report.expiresAt * 1000).toLocaleString()}.{report.canClaim && ' Keep this session to save it to your account.'}</p>}
        {report.expired && <p className="notice">The guest report expired. This session summary is still available.</p>}
        <div className="report-grid">
          <section className="card section">
            <h2>Question</h2>
            {report.room.questionTitle
              ? <QuestionView title={report.room.questionTitle} body={report.room.questionBody} problemId={report.room.problemId} />
              : <p className="muted">No question was presented.</p>}
          </section>
          {!report.expired && !report.room.retryOf && <section className="card section feedback">
            <h2>Feedback</h2>
            {report.feedback
              ? <p className="question-body">{report.feedback}</p>
              : <p className="muted">{host ? 'Write feedback for your candidate below.' : 'Your interviewer hasn’t published feedback yet. It will appear here automatically.'}</p>}
            {host && <form className="stack" onSubmit={publish}>
              <label>Write feedback<textarea name="feedback" defaultValue={report.feedback} required maxLength={8000} rows={5}
                placeholder="What went well, and one concrete thing to improve" /></label>
              <button className="primary" disabled={publishing}>{publishing ? 'Publishing…' : report.feedback ? 'Update feedback' : 'Publish feedback'}</button>
            </form>}
            {report.canClaim && !claiming && <button className="secondary" onClick={() => account ? void claim() : setClaiming(true)}>Keep this session</button>}
            {claiming && <div className="claim">
              <AuthForm initialSignup onAccount={user => { setAccount(user); void claim() }} />
              <button className="ghost" onClick={() => setClaiming(false)}>Cancel</button>
            </div>}
            {claimed && <p className="notice" role="status">Saved to your session history.</p>}
          </section>}
        </div>
        {!report.expired && <section className="card section">
          <div className="section-head">
            <h2>Final code</h2>
            {drafts.length > 1 && <div className="segmented" role="tablist" aria-label="Draft">
              {drafts.map(key => <button key={key} role="tab" aria-selected={shownLanguage === key}
                className={shownLanguage === key ? 'active' : ''} onClick={() => setLanguage(key)}>{languages[key].label}</button>)}
            </div>}
          </div>
          <pre className="code-block" data-testid="final-code">{report.drafts[shownLanguage] || 'No code was written.'}</pre>
        </section>}
        {!report.expired && <section className="card section">
          <div className="section-head">
            <h2>Session replay</h2>
            <button className="secondary" aria-expanded={showReplay} onClick={() => setShowReplay(!showReplay)}>
              {showReplay ? 'Close replay' : 'Open replay'}
            </button>
          </div>
          {showReplay && <Replay base={base} ticket={ticket} languages={drafts.length ? drafts : ['plain']} />}
        </section>}
      </>}
    </main>
  </>
}

'use client'

import { FormEvent, useEffect, useState } from 'react'
import { Access, CodeRun, Language, RunHistory, api, languages } from '@/lib/api'
import type { Collaboration, ConnectionStatus } from '@/lib/collaboration'

const labels: Record<string, string> = {
  running: 'Running', ok: 'Completed', compile_error: 'Compile error',
  runtime_error: 'Runtime error', timeout: 'Time limit exceeded',
  output_limit: 'Output limit exceeded', resource_limit: 'Resource limit exceeded',
  runner_error: 'Runner unavailable', interrupted: 'Interrupted',
}

export function RunOutput({ run }: { run: CodeRun }) {
  return <>
    <p className="muted">{labels[run.status] ?? run.status}{run.durationMs !== null ? ` · ${run.durationMs} ms` : ''}</p>
    {run.stdout && <><h3>Output</h3><pre>{run.stdout}</pre></>}
    {run.stderr && <><h3>Diagnostics</h3><pre>{run.stderr}</pre></>}
    {run.status === 'ok' && !run.stdout && !run.stderr && <p className="muted">Program produced no output.</p>}
  </>
}

export function RunArchive({ runs }: { runs: CodeRun[] }) {
  if (!runs.length) return null
  return <section className="card report-case run-archive">
    <h2>Execution history</h2>
    {runs.map(run => <details key={run.id}>
      <summary>{languages[run.language].label} · {labels[run.status] ?? run.status} · {new Date(run.createdAt).toLocaleTimeString()}</summary>
      <div className="run-detail">
        <p className="muted">{run.runtime} · {run.participantRole}</p>
        <RunOutput run={run} />
        {run.stdin && <><h3>Standard input</h3><pre>{run.stdin}</pre></>}
        <h3>Executed draft</h3><pre>{run.source}</pre>
      </div>
    </details>)}
  </section>
}

export default function ExecutionPanel({ id, access, language, collaboration, connection }: {
  id: string
  access: Access
  language: Language
  collaboration?: Collaboration
  connection: ConnectionStatus
}) {
  const [history, setHistory] = useState<RunHistory>()
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [expanded, setExpanded] = useState(false)
  const endpoint = `/rooms/${encodeURIComponent(id)}/runs?ticket=${encodeURIComponent(access.ticket)}`
  const running = history?.runs.some(run => run.status === 'running') ?? false
  const ready = connection === 'Saved' || connection === 'Live'
  const latest = history?.runs[0]

  useEffect(() => {
    let active = true
    async function refresh() {
      try {
        const result = await api<RunHistory>(endpoint)
        if (active) setHistory(result)
      } catch {
        // An active room may briefly lose its API connection.
      }
    }
    void refresh()
    const interval = setInterval(() => { if (!document.hidden) void refresh() }, 1500)
    return () => { active = false; clearInterval(interval) }
  }, [endpoint])

  async function run(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!collaboration || !ready || !history?.enabled || language === 'plain') return
    setBusy(true)
    setError('')
    setExpanded(true)
    try {
      const source = collaboration.doc.getText(`code:${language}`).toString()
      const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source))
      const sourceSha256 = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('')
      await api<CodeRun>(endpoint, { language, stdin: input, sourceSha256 })
      setHistory(await api<RunHistory>(endpoint))
    } catch (cause) {
      setError((cause as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (language === 'plain' && !latest) return null
  return <form className="execution-panel" onSubmit={run}>
    <div className="panel-heading">
      <strong>Console</strong>
      <div className="header-actions">
        {latest && <span className="muted" role="status">{labels[latest.status] ?? latest.status}</span>}
        <button type="button" className="secondary" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? 'Hide console' : 'Show console'}
        </button>
        {language !== 'plain' && <button className="primary" disabled={!history?.enabled || !ready || busy || running}>Run code</button>}
      </div>
    </div>
    {expanded && <div className="execution-body">
      {language !== 'plain' && <label>Standard input<textarea value={input} rows={3}
        maxLength={8192} onChange={event => setInput(event.target.value)} placeholder="Optional input for your program" /></label>}
      {history && !history.enabled && <p className="muted">Code execution is unavailable in this room.</p>}
      {history?.enabled && !ready && <p className="muted">Wait for the draft to sync before running.</p>}
      {error && <p role="alert" className="error">{error}</p>}
      {latest && <RunOutput run={latest} />}
    </div>}
  </form>
}

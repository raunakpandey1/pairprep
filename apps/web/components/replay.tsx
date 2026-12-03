'use client'

import { FormEvent, useEffect, useRef, useState } from 'react'
import { CodeRun, Language, api, languages } from '@/lib/api'
import { ReplayDocument, ReplayEdit, ReplayManifest, ReplayNote, ReplayPage, elapsed } from '@/lib/replay'
import { RunOutput } from './execution'

type Playback = {
  start: number
  end: number
  edits: ReplayEdit[]
  notes: ReplayNote[]
  canPublish: boolean
}

export default function Replay({ base, ticket, initialLanguage, runs }: {
  base: string
  ticket: string
  initialLanguage: Language
  runs: CodeRun[]
}) {
  const document = useRef<ReplayDocument | null>(null)
  const [playback, setPlayback] = useState<Playback>()
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [language, setLanguage] = useState(initialLanguage)
  const [code, setCode] = useState('')
  const [chosenRun, setChosenRun] = useState<CodeRun>()
  const [note, setNote] = useState('')
  const [startedPublish, setStartedPublish] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    async function load() {
      try {
        const manifest = await api<ReplayManifest>(`${base}/replay?ticket=${ticket}`)
        const edits: ReplayEdit[] = []
        let cursor: number | null = manifest.afterSeq
        let orderedTime = manifest.startMs
        while (active && cursor !== null) {
          const page: ReplayPage = await api<ReplayPage>(`${base}/replay/updates?ticket=${ticket}&after=${cursor}`)
          for (const edit of page.edits) {
            orderedTime = Math.max(orderedTime, edit.atMs)
            edits.push({ ...edit, atMs: orderedTime })
          }
          cursor = page.afterSeq
        }
        if (!active) return
        document.current = new ReplayDocument(manifest.snapshot, edits)
        setPlayback({ start: manifest.startMs, end: manifest.endMs, edits, notes: manifest.notes, canPublish: manifest.canPublish })
        // Display the untouched starter snapshot before applying any recorded event.
        setTime(manifest.startMs - 1)
      } catch (cause) {
        if (active) setError((cause as Error).message)
      }
    }
    void load()
    return () => {
      active = false
      document.current?.destroy()
      document.current = null
    }
  }, [base, ticket])

  useEffect(() => {
    if (playback && document.current) setCode(document.current.render(time, language))
  }, [time, language, playback])

  useEffect(() => {
    if (!playing || !playback) return
    const started = performance.now()
    const timer = setInterval(() => {
      const next = playbackTime.current + Math.round((performance.now() - started) * 4)
      setTime(Math.min(playback.end, next))
      if (next >= playback.end) setPlaying(false)
    }, 50)
    return () => clearInterval(timer)
  }, [playing, playback])

  const playbackTime = useRef(0)
  function togglePlayback() {
    if (!playback) return
    playbackTime.current = time >= playback.end ? playback.start - 1 : time
    if (!playing && time >= playback.end) setTime(playbackTime.current)
    setChosenRun(undefined)
    setPlaying(!playing)
  }

  function seek(next: number, draft?: Language, run?: CodeRun) {
    setPlaying(false)
    setTime(next)
    setChosenRun(run)
    if (draft) setLanguage(draft)
  }

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!playback || startedPublish) return
    setError('')
    setStartedPublish(true)
    try {
      const published = await api<ReplayNote>(`${base}/replay/feedback?ticket=${ticket}`, {
        atMs: Math.max(time, playback.start), language, body: note,
      })
      setPlayback(current => current && {
        ...current,
        notes: [...current.notes, published].sort((a, b) => a.atMs - b.atMs),
      })
      setNote('')
    } catch (cause) {
      setError((cause as Error).message)
    } finally {
      setStartedPublish(false)
    }
  }

  if (!playback) return error ? <p role="alert" className="error">{error}</p> : <p className="muted" role="status">Loading replay…</p>

  const { start, end, edits, notes, canPublish } = playback
  const previous = edits.findLast(edit => edit.atMs < time)
  const next = edits.find(edit => edit.atMs > time)
  const current = edits.findLast(edit => edit.atMs <= time)
  const label = (at: number) => elapsed(at - start)

  return <div className="replay">
    <div className="replay-transport">
      <button className="primary" onClick={togglePlayback}>{playing ? 'Pause' : 'Play 4×'}</button>
      <button className="secondary" onClick={() => seek(start - 1)}>Start of replay</button>
      <button className="secondary" onClick={() => seek(previous?.atMs ?? start - 1)} disabled={time < start}>Previous edit</button>
      <button className="secondary" onClick={() => seek(next?.atMs ?? end)} disabled={!next && time >= end}>Next edit</button>
      <button className="secondary" onClick={() => seek(end)}>End of replay</button>
    </div>
    <div className="replay-slider">
      <input type="range" aria-label="Replay position" aria-valuetext={label(time)} min={start - 1} max={end}
        value={time} onChange={event => seek(Number(event.target.value))} />
      <span className="timer" aria-label="Replay time">{label(time)} / {label(end)}</span>
    </div>
    <div className="report-head">
      <span className="muted">{chosenRun ? 'Executed draft' : current
        ? `${current.participant === 'candidate' ? 'Candidate' : 'Interviewer'} update at ${label(current.atMs)}`
        : 'Starting draft'}</span>
      <select aria-label="Replay language" value={language} onChange={event => { setChosenRun(undefined); setLanguage(event.target.value as Language) }}>
        {Object.entries(languages).map(([key, value]) => <option key={key} value={key}>{value.label}</option>)}
      </select>
    </div>
    <pre data-testid="replay-code">{(chosenRun?.source ?? code) || 'No code in this draft yet.'}</pre>
    {runs.length > 0 && <div className="replay-events">
      <h3>Code runs</h3>
      {[...runs].sort((a, b) => a.createdAt - b.createdAt).map(run =>
        <button className="secondary" key={run.id} onClick={() => seek(run.createdAt, run.language, run)}>
          {label(run.createdAt)} · {languages[run.language].label} run
        </button>,
      )}
      {chosenRun && <div className="run-detail"><RunOutput run={chosenRun} /></div>}
    </div>}
    <div className="replay-events">
      <h3>Feedback at specific moments</h3>
      {notes.length ? notes.map(item => <div className="replay-note" key={item.id}>
        <button className="secondary" onClick={() => seek(item.atMs, item.language)}>
          Jump to {label(item.atMs)} · {languages[item.language].label}
        </button>
        <p>{item.body}</p>
      </div>) : <p className="muted">No timestamped feedback yet.</p>}
    </div>
    {canPublish && <form className="entry-form" onSubmit={publish}>
      <label>Feedback at {label(time)}
        <textarea value={note} onChange={event => setNote(event.target.value)} maxLength={2000} required rows={3} />
      </label>
      <button className="primary" disabled={startedPublish || playing}>Publish timestamped feedback</button>
    </form>}
    {error && <p className="error" role="alert">{error}</p>}
  </div>
}

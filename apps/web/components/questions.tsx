'use client'

import { FormEvent, Fragment, useMemo, useState } from 'react'
import type { RoomState } from '@/lib/api'
import { Difficulty, Problem, findProblem, problemText, problems } from '@/lib/problems'
import { SearchIcon } from './icons'

export type Question = { title: string; body: string; problemId: string }

/** Render `code` spans from backticks as text nodes; never as HTML. */
function Inline({ text }: { text: string }) {
  return <>{text.split('`').map((part, index) => index % 2
    ? <code key={index}>{part}</code>
    : <Fragment key={index}>{part}</Fragment>)}</>
}

export function DifficultyBadge({ level }: { level: Difficulty }) {
  return <span className={`badge ${level.toLowerCase()}`}>{level}</span>
}

export function ProblemView({ problem }: { problem: Problem }) {
  return <article className="problem">
    <div className="problem-meta">
      <DifficultyBadge level={problem.difficulty} />
      {problem.topics.map(topic => <span className="topic" key={topic}>{topic}</span>)}
    </div>
    {problem.statement.map((paragraph, index) => <p key={index}><Inline text={paragraph} /></p>)}
    {problem.examples.map((example, index) => <section className="example" key={index} aria-label={`Example ${index + 1}`}>
      <h3>Example {index + 1}</h3>
      <dl>
        <dt>Input</dt><dd><code>{example.input}</code></dd>
        <dt>Output</dt><dd><code>{example.output}</code></dd>
        {example.explanation && <><dt>Explanation</dt><dd>{example.explanation}</dd></>}
      </dl>
    </section>)}
    <section aria-label="Constraints">
      <h3>Constraints</h3>
      <ul className="constraints">{problem.constraints.map(item => <li key={item}><code>{item}</code></li>)}</ul>
    </section>
    {problem.followUp && <p className="follow-up"><strong>Follow-up:</strong> {problem.followUp}</p>}
  </article>
}

/** The presented question: a built-in problem, or a custom title and text. */
export function QuestionView({ title, body, problemId }: { title: string; body: string; problemId: string }) {
  const problem = findProblem(problemId)
  if (problem) return <ProblemView problem={problem} />
  return body ? <p className="question-body">{body}</p> : null
}

const levels: ('All' | Difficulty)[] = ['All', 'Easy', 'Medium', 'Hard']

function Picker({ onCancel, onPresent, onInsert }: {
  onCancel: () => void
  onPresent: (question: Question) => Promise<void>
  onInsert: (question: Question) => Promise<void>
}) {
  const [tab, setTab] = useState<'bank' | 'custom'>('bank')
  const [search, setSearch] = useState('')
  const [level, setLevel] = useState<'All' | Difficulty>('All')
  const [selected, setSelected] = useState<Problem>()
  const [custom, setCustom] = useState({ title: '', body: '' })
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  const shown = useMemo(() => {
    const needle = search.trim().toLowerCase()
    return problems.filter(problem => (level === 'All' || problem.difficulty === level)
      && (!needle || problem.title.toLowerCase().includes(needle)
        || problem.topics.some(topic => topic.toLowerCase().includes(needle))))
  }, [search, level])

  const question: Question | undefined = tab === 'bank'
    ? selected && { title: selected.title, body: problemText(selected), problemId: selected.id }
    : custom.title.trim() ? { title: custom.title.trim(), body: custom.body, problemId: '' } : undefined

  async function run(action: (question: Question) => Promise<void>) {
    if (!question) return
    setPending(true)
    setError('')
    try {
      await action(question)
    } catch (cause) {
      setError((cause as Error).message)
      setPending(false)
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void run(onPresent)
  }

  return <form className="picker" onSubmit={submit}>
    <div className="segmented" role="tablist" aria-label="Question source">
      <button type="button" role="tab" aria-selected={tab === 'bank'} className={tab === 'bank' ? 'active' : ''} onClick={() => setTab('bank')}>Problem bank</button>
      <button type="button" role="tab" aria-selected={tab === 'custom'} className={tab === 'custom' ? 'active' : ''} onClick={() => setTab('custom')}>Custom question</button>
    </div>
    {tab === 'bank' && <>
      <div className="search">
        <SearchIcon size={16} />
        <input aria-label="Search problems" placeholder="Search by name or topic" value={search} onChange={event => setSearch(event.target.value)} />
      </div>
      <div className="chips" role="radiogroup" aria-label="Difficulty">
        {levels.map(value => <button type="button" key={value} role="radio" aria-checked={level === value}
          className={level === value ? 'chip active' : 'chip'} onClick={() => setLevel(value)}>{value}</button>)}
      </div>
      <ul className="problem-list" aria-label="Problems">
        {shown.map(problem => <li key={problem.id}>
          <button type="button" aria-pressed={selected?.id === problem.id} className={selected?.id === problem.id ? 'selected' : ''}
            onClick={() => setSelected(problem)}>
            <span>{problem.title}</span><DifficultyBadge level={problem.difficulty} />
          </button>
        </li>)}
        {shown.length === 0 && <li className="muted small">No problems match.</li>}
      </ul>
    </>}
    {tab === 'custom' && <>
      <label>Question title<input value={custom.title} required maxLength={120} onChange={event => setCustom({ ...custom, title: event.target.value })} /></label>
      <label>Description<textarea value={custom.body} rows={8} maxLength={8000} placeholder="Statement, examples, and constraints"
        onChange={event => setCustom({ ...custom, body: event.target.value })} /></label>
    </>}
    {error && <p role="alert" className="error">{error}</p>}
    <div className="picker-actions">
      <button className="primary" disabled={pending || !question}>Present to candidate</button>
      <button className="secondary" type="button" disabled={pending || !question} onClick={() => void run(onInsert)}
        title="Add the question text at the top of the shared editor">Insert in editor</button>
      <button className="ghost" type="button" onClick={onCancel}>Cancel</button>
    </div>
  </form>
}

export default function Questions({ room, host, present, insert }: {
  room: RoomState
  host: boolean
  present: (question: Question) => Promise<void>
  insert: (question: Question) => Promise<void>
}) {
  const [editing, setEditing] = useState(false)
  const problem = findProblem(room.problemId)

  return <div className="question-panel">
    <div className="panel-head">
      <span className="panel-title">Question</span>
      {host && !editing && room.questionTitle && <button className="ghost small" onClick={() => setEditing(true)}>Change question</button>}
    </div>
    <div className="panel-scroll">
      {editing ? <Picker onCancel={() => setEditing(false)}
        onPresent={async question => { await present(question); setEditing(false) }}
        onInsert={async question => { await insert(question); setEditing(false) }} />
        : room.questionTitle ? <>
          <h2 className="question-title">{room.questionTitle}</h2>
          <QuestionView title={room.questionTitle} body={room.questionBody} problemId={room.problemId} />
          {!problem && room.questionUrl && <a className="text-link small" href={room.questionUrl} target="_blank" rel="noreferrer noopener">Open original problem ↗</a>}
        </> : <div className="empty">
          <p className="empty-title">{host ? 'No question yet' : 'Waiting for a question'}</p>
          <p className="muted">{host ? 'Choose a problem from the bank or write your own. The candidate sees it once you present it.' : 'Your interviewer will present a question here.'}</p>
          {host && <button className="primary" onClick={() => setEditing(true)}>Choose a question</button>}
        </div>}
    </div>
  </div>
}

'use client'

import { FormEvent, useState } from 'react'
import type { RoomState } from '@/lib/api'

const collections = {
  'Blind 75': [
    ['Two Sum', 'https://leetcode.com/problems/two-sum/'],
    ['Valid Parentheses', 'https://leetcode.com/problems/valid-parentheses/'],
    ['Merge Two Sorted Lists', 'https://leetcode.com/problems/merge-two-sorted-lists/'],
  ],
  'NeetCode 150': [
    ['Contains Duplicate', 'https://leetcode.com/problems/contains-duplicate/'],
    ['Valid Anagram', 'https://leetcode.com/problems/valid-anagram/'],
    ['Binary Search', 'https://leetcode.com/problems/binary-search/'],
  ],
}

export type Question = { title: string; body: string; url: string }

export default function Questions({ room, host, present, insert }: {
  room: RoomState
  host: boolean
  present: (question: Question) => Promise<void>
  insert: (question: Question) => Promise<void>
}) {
  const [editing, setEditing] = useState(false)
  const [collection, setCollection] = useState<keyof typeof collections>('Blind 75')
  const [source, setSource] = useState<Question>({ title: '', body: '', url: '' })
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  async function apply(action: (question: Question) => Promise<void>) {
    setPending(true)
    setError('')
    try {
      await action(source)
      setEditing(false)
    } catch (cause) {
      setError((cause as Error).message)
    } finally {
      setPending(false)
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void apply(present)
  }

  return <div className="question-content">
    {room.questionTitle ? <>
      <h2>{room.questionTitle}</h2>
      {room.questionBody && <p className="question-body">{room.questionBody}</p>}
      {room.questionUrl && <a className="source-link" href={room.questionUrl} target="_blank" rel="noreferrer">Open original problem ↗</a>}
    </> : <p className="muted">{host ? 'Add a custom prompt or choose one from a sheet.' : 'The interviewer hasn’t presented a question yet.'}</p>}
    {host && !editing && <button className="secondary" onClick={() => setEditing(true)}>{room.questionTitle ? 'Change question' : 'Choose a question'}</button>}
    {host && editing && <form onSubmit={submit} className="question-form">
      <label>Problem sheet<select value={collection} onChange={event => setCollection(event.target.value as keyof typeof collections)}>
        {Object.keys(collections).map(name => <option key={name}>{name}</option>)}
      </select></label>
      <div className="problem-list">{collections[collection].map(([title, url]) =>
        <button type="button" key={title} onClick={() => setSource({ title, url, body: '' })}>{title}<span>→</span></button>,
      )}</div>
      <label>Question title<input value={source.title} required maxLength={120} onChange={event => setSource({ ...source, title: event.target.value })} /></label>
      <label>Statement, examples, or constraints<textarea value={source.body} rows={5} maxLength={8000} onChange={event => setSource({ ...source, body: event.target.value })} /></label>
      {source.url && <p className="muted">Source link will be shared with the candidate.</p>}
      {error && <p role="alert" className="error">{error}</p>}
      <button className="primary" disabled={pending}>Present question</button>
      <button className="secondary" type="button" disabled={pending || !source.title} onClick={() => void apply(insert)}>Insert in editor</button>
      <button className="text-button" type="button" onClick={() => setEditing(false)}>Cancel</button>
    </form>}
  </div>
}

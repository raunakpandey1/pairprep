'use client'

import { FormEvent, useState } from 'react'
import { useRouter } from 'next/navigation'
import { resolveJoinCode } from '@/lib/rooms'

export default function JoinCodeForm({ compact = false, placeholder = 'ABC-234' }: { compact?: boolean; placeholder?: string }) {
  const router = useRouter()
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      router.push(`/rooms/${await resolveJoinCode(code)}`)
    } catch (cause) {
      setError((cause as Error).message)
      setBusy(false)
    }
  }

  return <form className={compact ? 'join-code compact' : 'join-code'} onSubmit={submit}>
    <label className="sr-only" htmlFor={compact ? 'join-code-side' : 'join-code-main'}>Room code</label>
    <div className="join-code-row">
      <input id={compact ? 'join-code-side' : 'join-code-main'} value={code} required minLength={6} maxLength={7}
        autoComplete="off" spellCheck={false} placeholder={placeholder} inputMode="text"
        onChange={event => setCode(event.target.value.toUpperCase())} />
      <button className="secondary" disabled={busy || code.replace(/[\s-]/g, '').length !== 6}>{busy ? 'Joining…' : 'Join'}</button>
    </div>
    {error && <p className="error small" role="alert">{error}</p>}
  </form>
}

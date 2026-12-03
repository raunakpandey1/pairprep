'use client'

import { FormEvent, useEffect, useState } from 'react'
import { Account, api } from '@/lib/api'

export default function AuthForm({ onAccount, initialSignup = false }: {
  onAccount: (user: Account) => void
  initialSignup?: boolean
}) {
  const [signup, setSignup] = useState(initialSignup)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [pilot, setPilot] = useState(false)

  useEffect(() => {
    let active = true
    api<{ pilotSignup: boolean }>('/me').then(result => {
      if (active) setPilot(result.pilotSignup)
    }).catch(() => {})
    return () => { active = false }
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      const user = await api<Account>(signup ? '/signup' : '/login', Object.fromEntries(fields))
      onAccount(user)
    } catch (cause) {
      setError((cause as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return <form className="entry-form" onSubmit={submit}>
    <h2>{signup ? 'Create an account' : 'Sign in'}</h2>
    <label>Username<input name="username" autoComplete="username" minLength={3} maxLength={30} required /></label>
    <label>Password<input type="password" name="password" autoComplete={signup ? 'new-password' : 'current-password'} minLength={8} required /></label>
    {signup && pilot && <label>Pilot signup code<input name="pilotCode" type="password" autoComplete="off" required maxLength={128} /></label>}
    {error && <p className="error" role="alert">{error}</p>}
    <button className="primary" disabled={busy}>{signup ? 'Create account' : 'Sign in'}</button>
    <button type="button" className="text-button" onClick={() => { setSignup(!signup); setError('') }}>
      {signup ? 'Already have an account? Sign in' : 'Create an account'}
    </button>
  </form>
}

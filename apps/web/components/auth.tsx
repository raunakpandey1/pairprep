'use client'

import { FormEvent, useState } from 'react'
import { Account, api } from '@/lib/api'
import { useAccount } from '@/lib/account'

export default function AuthForm({ onAccount, initialSignup = false }: {
  onAccount: (user: Account) => void
  initialSignup?: boolean
}) {
  const { pilotSignup } = useAccount()
  const [signup, setSignup] = useState(initialSignup)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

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

  return <form className="auth-form" onSubmit={submit}>
    <div className="auth-head">
      <h2>{signup ? 'Create your account' : 'Welcome back'}</h2>
      <p className="muted">{signup ? 'Keep interview reports and practice history in one place.' : 'Sign in to see your sessions.'}</p>
    </div>
    <label>Username<input name="username" autoComplete="username" minLength={3} maxLength={30} required /></label>
    <label>Password<input type="password" name="password" autoComplete={signup ? 'new-password' : 'current-password'} minLength={8} maxLength={128} required /></label>
    {signup && pilotSignup && <label>Pilot signup code<input name="pilotCode" type="password" autoComplete="off" required maxLength={128} /></label>}
    {error && <p className="error" role="alert">{error}</p>}
    <button className="primary wide" disabled={busy}>{busy ? 'Please wait…' : signup ? 'Create account' : 'Sign in'}</button>
    <p className="auth-switch muted">{signup ? 'Already have an account?' : 'New to PairPrep?'}{' '}
      <button type="button" className="text-button" onClick={() => { setSignup(!signup); setError('') }}>
        {signup ? 'Sign in instead' : 'Create one'}
      </button>
    </p>
  </form>
}

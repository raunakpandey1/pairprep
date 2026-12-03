'use client'

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import AppShell from '@/components/app-shell'
import Topbar from '@/components/topbar'
import { useAccount } from '@/lib/account'
import { Device, Profile, api } from '@/lib/api'
import { formatDate } from '@/lib/rooms'

type Filter = 'all' | 'interviewer' | 'candidate' | 'practice'
const filters: [Filter, string][] = [['all', 'All'], ['interviewer', 'Interviewer'], ['candidate', 'Candidate'], ['practice', 'Practice']]

function relative(seconds: number) {
  const minutes = Math.round((Date.now() / 1000 - seconds) / 60)
  if (minutes < 2) return 'Active now'
  if (minutes < 60) return `Active ${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `Active ${hours} h ago`
  return `Active ${formatDate(seconds)}`
}

export default function ProfilePage() {
  const { account, history, setAccount, signOut } = useAccount()
  const [profile, setProfile] = useState<Profile>()
  const [devices, setDevices] = useState<Device[]>()
  const [filter, setFilter] = useState<Filter>('all')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [saving, setSaving] = useState(false)

  const loadDevices = useCallback(async () => {
    setDevices((await api<{ sessions: Device[] }>('/sessions')).sessions)
  }, [])

  useEffect(() => {
    if (!account) return
    api<Profile>('/profile').then(setProfile).catch(cause => setError((cause as Error).message))
    loadDevices().catch(cause => setError((cause as Error).message))
  }, [account, loadDevices])

  const shown = useMemo(() => (history ?? []).filter(room => filter === 'all'
    || (filter === 'practice' ? Boolean(room.retryOf) : !room.retryOf && room.role === filter)), [history, filter])

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const fields = new FormData(form)
    setError('')
    setNotice('')
    if (fields.get('newPassword') !== fields.get('confirmPassword')) {
      setError('The new passwords do not match.')
      return
    }
    setSaving(true)
    try {
      await api('/password', { currentPassword: fields.get('currentPassword'), newPassword: fields.get('newPassword') })
      form.reset()
      setNotice('Password changed. Other devices were signed out.')
      await loadDevices()
    } catch (cause) {
      setError((cause as Error).message)
    } finally {
      setSaving(false)
    }
  }

  async function revoke(input: { id: string } | { others: true }) {
    setError('')
    setNotice('')
    try {
      await api('/sessions/revoke', input)
      if ('others' in input) setNotice('Signed out of all other devices.')
      await loadDevices()
    } catch (cause) {
      setError((cause as Error).message)
    }
  }

  if (account === undefined) return <><Topbar /><main className="entry"><p className="muted" role="status">Loading your profile…</p></main></>
  if (!account) return <><Topbar /><main className="entry"><section className="card entry-card">
    <h1>Sign in to see your profile</h1>
    <p className="muted">Use the Sign in button above. Your sessions and reports will be here.</p>
    <Link className="text-link" href="/">Back to PairPrep</Link>
  </section></main></>

  const stats = profile?.stats
  return <>
    <Topbar />
    <AppShell>
      <main className="profile">
        <header className="card profile-head">
          <span className="avatar xl" aria-hidden="true">{account.username.slice(0, 1).toUpperCase()}</span>
          <div>
            <h1>{account.username}</h1>
            <p className="muted">Member since {formatDate(account.createdAt)}</p>
          </div>
        </header>
        <section className="stat-grid" aria-label="Interview statistics">
          <div className="card stat"><strong>{stats?.asInterviewer ?? '–'}</strong><span>Interviews hosted</span></div>
          <div className="card stat"><strong>{stats?.asCandidate ?? '–'}</strong><span>Interviews as candidate</span></div>
          <div className="card stat"><strong>{stats?.practiceAttempts ?? '–'}</strong><span>Practice attempts</span></div>
        </section>
        {error && <p className="error" role="alert">{error}</p>}
        {notice && <p className="notice" role="status">{notice}</p>}

        <section className="card section" id="history" aria-labelledby="history-title">
          <div className="section-head">
            <h2 id="history-title">All sessions</h2>
            <div className="segmented" role="tablist" aria-label="Filter sessions">
              {filters.map(([key, label]) => <button key={key} role="tab" aria-selected={filter === key}
                className={filter === key ? 'active' : ''} onClick={() => setFilter(key)}>{label}</button>)}
            </div>
          </div>
          {shown.length === 0 && <p className="muted">No sessions here yet.</p>}
          <ul className="session-list">
            {shown.map(room => <li key={room.id}>
              <Link href={`/rooms/${room.id}`} className="session-row">
                <span className="session-title">{room.questionTitle || 'Untitled interview'}</span>
                <span className={`tag ${room.retryOf ? 'practice' : room.role}`}>{room.retryOf ? 'Practice' : room.role === 'interviewer' ? 'Interviewer' : 'Candidate'}</span>
                <span className="muted small">{room.endedAt ? formatDate(room.endedAt) : 'Open now'}</span>
                <span className="session-open" aria-hidden="true">→</span>
              </Link>
            </li>)}
          </ul>
        </section>

        <div className="two-col">
          <section className="card section" aria-labelledby="password-title">
            <h2 id="password-title">Change password</h2>
            <form className="stack" onSubmit={changePassword}>
              <label>Current password<input type="password" name="currentPassword" autoComplete="current-password" required minLength={8} maxLength={128} /></label>
              <label>New password<input type="password" name="newPassword" autoComplete="new-password" required minLength={8} maxLength={128} /></label>
              <label>Confirm new password<input type="password" name="confirmPassword" autoComplete="new-password" required minLength={8} maxLength={128} /></label>
              <button className="primary" disabled={saving}>{saving ? 'Saving…' : 'Update password'}</button>
            </form>
          </section>
          <section className="card section" aria-labelledby="devices-title">
            <div className="section-head">
              <h2 id="devices-title">Active sessions</h2>
              {devices && devices.length > 1 && <button className="secondary" onClick={() => revoke({ others: true })}>Sign out other devices</button>}
            </div>
            <ul className="device-list">
              {devices?.map(device => <li key={device.id}>
                <div><span className="device-name"><strong>{device.device}</strong>{device.current && <span className="tag current">This device</span>}</span>
                  <span className="muted small">{device.current ? 'Active now' : relative(device.lastSeenAt)} · Signed in {formatDate(device.createdAt)}</span></div>
                {!device.current && <button className="ghost danger-text" onClick={() => revoke({ id: device.id })}>Sign out</button>}
              </li>)}
            </ul>
            <button className="ghost danger-text" onClick={async () => { await signOut().catch(() => undefined); setAccount(null) }}>Sign out of this device</button>
          </section>
        </div>
      </main>
    </AppShell>
  </>
}

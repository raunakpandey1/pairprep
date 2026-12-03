'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import AppShell from '@/components/app-shell'
import JoinCodeForm from '@/components/join-code'
import Topbar from '@/components/topbar'
import HeroIllustration from '@/components/hero-illustration'
import { useAccount } from '@/lib/account'
import { createRoom } from '@/lib/rooms'

function CreateRoomButton({ label = 'Create interview room' }: { label?: string }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return <>
    <button className="primary large" disabled={busy} onClick={async () => {
      setBusy(true)
      setError('')
      try {
        router.push(`/rooms/${await createRoom()}`)
      } catch (cause) {
        setError((cause as Error).message)
        setBusy(false)
      }
    }}>{busy ? 'Creating…' : label}</button>
    {error && <p className="error" role="alert">{error}</p>}
  </>
}

const features = [
  { title: 'One shared editor', body: 'Both people see every keystroke and cursor. The interviewer can watch or co-edit.' },
  { title: 'Real interview problems', body: 'Pick from classic problems with full statements, examples, and constraints, or write your own.' },
  { title: 'Feedback that sticks', body: 'Replay the session, leave notes at exact moments, and keep the report in your history.' },
]

export default function Home() {
  const { account, pilotSignup, error } = useAccount()

  if (account) return <>
    <Topbar />
    <AppShell>
      <main className="dashboard">
        <header className="page-head">
          <p className="eyebrow">Dashboard</p>
          <h1>Welcome back, {account.username}</h1>
          <p className="muted">Start a mock interview or join your partner’s room.</p>
        </header>
        <div className="action-grid">
          <section className="card action-card">
            <h2>Host an interview</h2>
            <p className="muted">Create a room, share the code or link, and admit your candidate when you’re ready.</p>
            <CreateRoomButton />
          </section>
          <section className="card action-card">
            <h2>Join an interview</h2>
            <p className="muted">Enter the 6-character code your interviewer shared.</p>
            <JoinCodeForm />
          </section>
        </div>
      </main>
    </AppShell>
  </>

  return <>
    <Topbar />
    <main className="landing">
      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow">Mock coding interviews</p>
          <h1>Practice coding interviews <span className="gradient-text">together.</span></h1>
          <p className="lead">Bring a partner, solve a problem in the same editor, and review the interview afterward. No setup, no downloads.</p>
          {account === undefined && <p className="muted" role="status">Connecting to PairPrep…</p>}
          {account === null && !pilotSignup && <div className="hero-actions">
            <CreateRoomButton />
            <span className="hero-or" aria-hidden="true">or</span>
            <JoinCodeForm placeholder="Enter room code" />
          </div>}
          {account === null && pilotSignup && <p className="muted">Sign in to host a room, or open the invitation your interviewer sent.</p>}
          {account === null && !pilotSignup && <p className="muted small">Host or join as a guest. Create an account to keep reports in your history.</p>}
          {error && <p className="error" role="alert">{error}</p>}
        </div>
        <div className="hero-visual"><HeroIllustration /></div>
      </section>
      <section className="feature-grid" aria-label="What PairPrep does">
        {features.map(feature => <article className="card feature" key={feature.title}>
          <h2>{feature.title}</h2><p className="muted">{feature.body}</p>
        </article>)}
      </section>
    </main>
  </>
}

'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useAccount } from '@/lib/account'
import { useTheme } from '@/lib/theme'
import { formatDate } from '@/lib/rooms'
import AuthDialog from './auth-dialog'
import ThemeToggle from './theme-toggle'
import { ClockIcon, LogOutIcon, MoonIcon, SunIcon, UserIcon } from './icons'

export default function AccountMenu() {
  const router = useRouter()
  const { account, setAccount, signOut } = useAccount()
  const { theme, toggle } = useTheme()
  const [open, setOpen] = useState(false)
  const [auth, setAuth] = useState<'signin' | 'signup' | null>(null)
  const menu = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    function outside(event: PointerEvent) {
      if (!menu.current?.contains(event.target as Node)) setOpen(false)
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [open])

  if (account === undefined) return <ThemeToggle />
  if (!account) return <>
    <ThemeToggle />
    <button className="ghost" onClick={() => setAuth('signin')}>Sign in</button>
    <button className="secondary" onClick={() => setAuth('signup')}>Sign up</button>
    <AuthDialog mode={auth} onClose={() => setAuth(null)} onAccount={user => { setAccount(user); setAuth(null) }} />
  </>

  const initial = account.username.slice(0, 1).toUpperCase()
  return <div className="account-menu" ref={menu}>
    <button className="avatar-button" aria-haspopup="menu" aria-expanded={open} aria-label={`Account menu for ${account.username}`}
      onClick={() => setOpen(!open)}>
      <span className="avatar" aria-hidden="true">{initial}</span>
    </button>
    {open && <div className="menu" role="menu">
      <div className="menu-head">
        <span className="avatar large" aria-hidden="true">{initial}</span>
        <div><strong>{account.username}</strong><span className="muted small">Member since {formatDate(account.createdAt)}</span></div>
      </div>
      <Link role="menuitem" href="/profile" onClick={() => setOpen(false)}><UserIcon />Profile</Link>
      <Link role="menuitem" href="/profile#history" onClick={() => setOpen(false)}><ClockIcon />Session history</Link>
      <button role="menuitem" onClick={toggle}>{theme === 'dark' ? <SunIcon /> : <MoonIcon />}{theme === 'dark' ? 'Light theme' : 'Dark theme'}</button>
      <hr />
      <button role="menuitem" onClick={async () => {
        setOpen(false)
        await signOut().catch(() => undefined)
        router.push('/')
      }}><LogOutIcon />Sign out</button>
    </div>}
  </div>
}

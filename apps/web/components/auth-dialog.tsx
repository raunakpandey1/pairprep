'use client'

import { useEffect, useRef } from 'react'
import type { Account } from '@/lib/api'
import AuthForm from './auth'

/** A modal sign-in / sign-up form built on the native dialog element. */
export default function AuthDialog({ mode, onClose, onAccount }: {
  mode: 'signin' | 'signup' | null
  onClose: () => void
  onAccount: (account: Account) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (mode && !element.open) element.showModal()
    if (!mode && element.open) element.close()
  }, [mode])

  return <dialog ref={dialog} className="dialog" onClose={onClose} aria-label={mode === 'signup' ? 'Create an account' : 'Sign in'}
    onClick={event => { if (event.target === dialog.current) onClose() }}>
    {mode && <div className="dialog-body">
      <button type="button" className="dialog-close icon-button" aria-label="Close" onClick={onClose}>×</button>
      <AuthForm key={mode} initialSignup={mode === 'signup'} onAccount={onAccount} />
    </div>}
  </dialog>
}

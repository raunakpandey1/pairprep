'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Account, Summary, api } from './api'

type AccountState = {
  /** `undefined` while the first check is in flight. */
  account: Account | null | undefined
  pilotSignup: boolean
  error: string
  history: Summary[] | undefined
  setAccount: (account: Account | null) => void
  refreshHistory: () => Promise<void>
  signOut: () => Promise<void>
}

const AccountContext = createContext<AccountState | null>(null)

export function AccountProvider({ children }: { children: ReactNode }) {
  const [account, setAccount] = useState<Account | null>()
  const [pilotSignup, setPilotSignup] = useState(false)
  const [error, setError] = useState('')
  const [history, setHistory] = useState<Summary[]>()

  useEffect(() => {
    const controller = new AbortController()
    api<{ account: Account | null; pilotSignup: boolean }>('/me', undefined, { waitForBackend: true, signal: controller.signal })
      .then(result => {
        setAccount(result.account)
        setPilotSignup(result.pilotSignup)
      })
      .catch(cause => {
        if (controller.signal.aborted) return
        setError((cause as Error).message)
        setAccount(null)
      })
    return () => controller.abort()
  }, [])

  const refreshHistory = useCallback(async () => {
    if (!account) return
    try {
      const result = await api<{ rooms: Summary[] }>('/rooms')
      setHistory(result.rooms)
    } catch {
      setHistory([])
    }
  }, [account])

  useEffect(() => {
    if (!account) setHistory(undefined)
  }, [account])

  const signOut = useCallback(async () => {
    await api('/logout', {})
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith('pairprep-access:')) sessionStorage.removeItem(key)
    }
    setAccount(null)
  }, [])

  const value = useMemo(
    () => ({ account, pilotSignup, error, history, setAccount, refreshHistory, signOut }),
    [account, pilotSignup, error, history, refreshHistory, signOut],
  )
  return <AccountContext.Provider value={value}>{children}</AccountContext.Provider>
}

export function useAccount(): AccountState {
  const value = useContext(AccountContext)
  if (!value) throw new Error('useAccount must be used inside AccountProvider')
  return value
}

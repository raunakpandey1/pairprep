import type { ReactNode } from 'react'
import Brand from './brand'
import AccountMenu from './account-menu'

export default function Topbar({ children }: { children?: ReactNode }) {
  return <header className="topbar">
    <Brand />
    <div className="topbar-right">{children}<AccountMenu /></div>
  </header>
}

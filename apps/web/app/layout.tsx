import type { Metadata } from 'next'
import './styles.css'

export const metadata: Metadata = {
  title: 'PairPrep — Coding interview practice',
  description: 'Practice a coding interview with a friend and review it together.',
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>
}

'use client'

import { useTheme } from '@/lib/theme'
import { MoonIcon, SunIcon } from './icons'

export default function ThemeToggle() {
  const { theme, toggle } = useTheme()
  const label = theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'
  return <button type="button" className="icon-button" onClick={toggle} aria-label={label} title={label}>
    {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
  </button>
}

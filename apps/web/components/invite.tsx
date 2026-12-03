'use client'

import { useEffect, useRef, useState } from 'react'
import { formatCode } from '@/lib/rooms'
import { CheckIcon, CopyIcon, LinkIcon } from './icons'

/** Share a room by its short code or its full link. */
export default function Invite({ code }: { code: string | null }) {
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState<'code' | 'link' | null>(null)
  const [error, setError] = useState('')
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    function outside(event: PointerEvent) {
      if (!box.current?.contains(event.target as Node)) setOpen(false)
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

  async function copy(kind: 'code' | 'link', text: string) {
    setError('')
    try {
      await navigator.clipboard.writeText(text)
      setCopied(kind)
      setTimeout(() => setCopied(null), 2000)
    } catch {
      setError(kind === 'code' ? 'Copy the code shown above.' : 'Copy the room URL from your address bar.')
    }
  }

  return <div className="invite" ref={box}>
    <button className="primary" aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(!open)}>Invite</button>
    {open && <div className="popover" role="dialog" aria-label="Invite a candidate">
      <p className="popover-title">Invite your candidate</p>
      {code && <>
        <p className="muted small">They can enter this code on the PairPrep home page.</p>
        <div className="code-box">
          <span className="join-code-value" aria-label="Room code">{formatCode(code)}</span>
          <button className="secondary" onClick={() => copy('code', code)}>{copied === 'code' ? <><CheckIcon size={16} />Copied</> : <><CopyIcon size={16} />Copy code</>}</button>
        </div>
        <div className="divider"><span>or</span></div>
      </>}
      <button className="secondary wide" onClick={() => copy('link', window.location.href)}>
        {copied === 'link' ? <><CheckIcon size={16} />Link copied</> : <><LinkIcon size={16} />Copy invite link</>}
      </button>
      {error && <p className="error small" role="alert">{error}</p>}
    </div>}
  </div>
}

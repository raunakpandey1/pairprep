'use client'

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { ChevronIcon } from './icons'

const MIN = 22
const MAX = 65
const DEFAULT = 36

function clamp(value: number) {
  return Math.min(MAX, Math.max(MIN, value))
}

/**
 * Two side-by-side panes with a draggable divider. Drag the divider (or focus
 * it and use the arrow keys) to resize; double-click to reset. The chevron
 * collapses the left pane. The width is remembered per browser.
 */
export default function Split({ left, right, storageKey, label }: {
  left: ReactNode
  right: ReactNode
  storageKey: string
  label: string
}) {
  const container = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(DEFAULT)
  const [collapsed, setCollapsed] = useState(false)
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null') as { width?: number; collapsed?: boolean } | null
      if (typeof saved?.width === 'number') setWidth(clamp(saved.width))
      if (typeof saved?.collapsed === 'boolean') setCollapsed(saved.collapsed)
    } catch { /* ignore a malformed preference */ }
  }, [storageKey])

  const save = useCallback((next: { width: number; collapsed: boolean }) => {
    try { localStorage.setItem(storageKey, JSON.stringify(next)) } catch { /* private mode */ }
  }, [storageKey])

  function widthAt(clientX: number) {
    const box = container.current?.getBoundingClientRect()
    return box ? clamp(((clientX - box.left) / box.width) * 100) : width
  }

  function start(event: PointerEvent<HTMLDivElement>) {
    if (collapsed || event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    setDragging(true)
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    if (dragging) setWidth(widthAt(event.clientX))
  }

  function stop(event: PointerEvent<HTMLDivElement>) {
    if (!dragging) return
    event.currentTarget.releasePointerCapture(event.pointerId)
    setDragging(false)
    const next = widthAt(event.clientX)
    setWidth(next)
    save({ width: next, collapsed })
  }

  function keys(event: KeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? 10 : 2
    let next: number | undefined
    if (event.key === 'ArrowLeft') next = width - step
    else if (event.key === 'ArrowRight') next = width + step
    else if (event.key === 'Home') next = MIN
    else if (event.key === 'End') next = MAX
    if (next === undefined) return
    event.preventDefault()
    setWidth(clamp(next))
    save({ width: clamp(next), collapsed })
  }

  function toggle() {
    const next = !collapsed
    setCollapsed(next)
    save({ width, collapsed: next })
  }

  return <div ref={container} className="split" data-dragging={dragging} data-collapsed={collapsed}
    style={{ gridTemplateColumns: collapsed ? '0 12px minmax(0, 1fr)' : `${width}% 12px minmax(0, 1fr)` }}>
    <div className="split-pane" hidden={collapsed}>{left}</div>
    <div className="split-handle" role="separator" aria-orientation="vertical" aria-label={`Resize ${label}`}
      aria-valuemin={MIN} aria-valuemax={MAX} aria-valuenow={collapsed ? 0 : Math.round(width)} tabIndex={collapsed ? -1 : 0}
      onPointerDown={start} onPointerMove={move} onPointerUp={stop} onPointerCancel={stop}
      onDoubleClick={() => { setWidth(DEFAULT); save({ width: DEFAULT, collapsed }) }} onKeyDown={keys}>
      <button type="button" className="split-toggle" onClick={toggle} onPointerDown={event => event.stopPropagation()}
        aria-label={collapsed ? `Show ${label}` : `Hide ${label}`} title={collapsed ? `Show ${label}` : `Hide ${label}`}>
        <ChevronIcon size={14} direction={collapsed ? 'right' : 'left'} />
      </button>
    </div>
    <div className="split-pane">{right}</div>
  </div>
}

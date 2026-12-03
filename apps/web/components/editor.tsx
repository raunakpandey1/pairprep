'use client'

import Editor, { loader, type Monaco, type OnMount } from '@monaco-editor/react'
import type { editor } from 'monaco-editor'
import { useEffect, useRef, useState } from 'react'
import { MonacoBinding } from 'y-monaco'
import type { Collaboration } from '@/lib/collaboration'
import { useTheme } from '@/lib/theme'

loader.config({ paths: { vs: '/monaco/vs' } })

type Mounted = { editor: editor.IStandaloneCodeEditor; monaco: Monaco }

function defineThemes(monaco: Monaco) {
  monaco.editor.defineTheme('pairprep-dark', {
    base: 'vs-dark',
    inherit: true,
    rules: [],
    colors: {
      'editor.background': '#0f1726',
      'editorLineNumber.foreground': '#4b5b75',
      'editorLineNumber.activeForeground': '#cbd5e1',
      'editor.lineHighlightBackground': '#16213a',
      'editorCursor.foreground': '#34d399',
      'editor.selectionBackground': '#1e4d45',
      'editorWidget.background': '#111a2b',
    },
  })
  monaco.editor.defineTheme('pairprep-light', {
    base: 'vs',
    inherit: true,
    rules: [],
    colors: {
      'editor.background': '#ffffff',
      'editorLineNumber.foreground': '#a0aec0',
      'editorLineNumber.activeForeground': '#25364f',
      'editor.lineHighlightBackground': '#f4f7fb',
      'editorCursor.foreground': '#059669',
      'editor.selectionBackground': '#c7f0e0',
    },
  })
}

/** The shared plain-text editor, bound to the room's Yjs document. */
export default function SharedEditor({ collaboration, readOnly }: {
  collaboration: Collaboration
  readOnly: boolean
}) {
  const { theme } = useTheme()
  const [mounted, setMounted] = useState<Mounted>()
  const [peers, setPeers] = useState<[number, string][]>([])
  const viewState = useRef<editor.ICodeEditorViewState | null>(null)

  const onMount: OnMount = (editor, monaco) => {
    defineThemes(monaco)
    monaco.editor.setTheme(theme === 'dark' ? 'pairprep-dark' : 'pairprep-light')
    setMounted({ editor, monaco })
  }

  useEffect(() => {
    mounted?.monaco.editor.setTheme(theme === 'dark' ? 'pairprep-dark' : 'pairprep-light')
  }, [mounted, theme])

  useEffect(() => {
    if (!mounted) return
    const model = mounted.monaco.editor.createModel('', 'plaintext')
    mounted.editor.setModel(model)
    const binding = new MonacoBinding(
      collaboration.doc.getText('code:plain'), model,
      new Set([mounted.editor]), collaboration.awareness,
    )
    // A rebuilt document keeps the reader's scroll position and cursor.
    if (viewState.current) mounted.editor.restoreViewState(viewState.current)
    return () => {
      viewState.current = mounted.editor.saveViewState()
      binding.destroy()
      if (mounted.editor.getModel() === model) mounted.editor.setModel(null)
      model.dispose()
    }
  }, [mounted, collaboration])

  useEffect(() => {
    function readPresence() {
      setPeers([...collaboration.awareness.getStates()]
        .filter(([id, state]) => id !== collaboration.doc.clientID && state.user?.name)
        .map(([id, state]) => [id, String(state.user.name).slice(0, 40)]))
    }
    collaboration.awareness.on('change', readPresence)
    readPresence()
    return () => { collaboration.awareness.off('change', readPresence) }
  }, [collaboration])

  return <div className="editor-body">
    <div className="presence" aria-label="Remote participants">
      {peers.map(([id, name]) => <span key={id}><i />{name}</span>)}
    </div>
    {/* Cursor labels. Names are JSON-escaped and stripped of markup characters. */}
    <style>{peers.map(([id, name]) =>
      `.yRemoteSelectionHead-${id}::after { content: ${JSON.stringify(name.replace(/[<>\n\r\\]/g, ''))}; }`,
    ).join('\n')}</style>
    <Editor height="100%" onMount={onMount} theme={theme === 'dark' ? 'pairprep-dark' : 'pairprep-light'} options={{
      readOnly,
      ariaLabel: 'Shared code editor',
      accessibilitySupport: 'on',
      automaticLayout: true,
      minimap: { enabled: false },
      fontFamily: 'var(--code-font)',
      fontSize: 14,
      lineHeight: 22,
      padding: { top: 16, bottom: 16 },
      scrollBeyondLastLine: false,
      smoothScrolling: true,
      wordWrap: 'on',
      tabSize: 4,
      insertSpaces: true,
      renderLineHighlight: 'line',
      guides: { indentation: true },
      bracketPairColorization: { enabled: false },
    }} loading={<p className="muted editor-loading">Loading editor…</p>} />
  </div>
}

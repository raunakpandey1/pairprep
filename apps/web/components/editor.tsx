'use client'

import Editor, { loader, type Monaco, type OnMount } from '@monaco-editor/react'
import type { editor } from 'monaco-editor'
import { useEffect, useState } from 'react'
import { MonacoBinding } from 'y-monaco'
import { Language, languages } from '@/lib/api'
import type { Collaboration } from '@/lib/collaboration'

loader.config({ paths: { vs: '/monaco/vs' } })

type Mounted = { editor: editor.IStandaloneCodeEditor; monaco: Monaco }

export default function SharedEditor({ collaboration, language, readOnly }: {
  collaboration: Collaboration
  language: Language
  readOnly: boolean
}) {
  const [mounted, setMounted] = useState<Mounted>()
  const [peers, setPeers] = useState<[number, string][]>([])
  const onMount: OnMount = (editor, monaco) => {
    monaco.editor.defineTheme('pairprep', {
      base: 'vs-dark',
      inherit: true,
      rules: [],
      colors: {
        'editor.background': '#161a20',
        'editorLineNumber.foreground': '#687683',
        'editorLineNumber.activeForeground': '#c6d4db',
        'editor.lineHighlightBackground': '#202730',
        'editorCursor.foreground': '#99e7c4',
        'editor.selectionBackground': '#305448',
      },
    })
    monaco.editor.setTheme('pairprep')
    setMounted({ editor, monaco })
  }

  useEffect(() => {
    if (!mounted) return
    const model = mounted.monaco.editor.createModel('', languages[language].mode)
    mounted.editor.setModel(model)
    const binding = new MonacoBinding(
      collaboration.doc.getText(`code:${language}`), model,
      new Set([mounted.editor]), collaboration.awareness,
    )
    return () => {
      binding.destroy()
      if (mounted.editor.getModel() === model) mounted.editor.setModel(null)
      model.dispose()
    }
  }, [mounted, collaboration, language])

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
    <style>{peers.map(([id, name]) =>
      `.yRemoteSelectionHead-${id}::after { content: ${JSON.stringify(name.replace(/[<>\n\r]/g, ''))}; }`,
    ).join('\n')}</style>
    <Editor height="100%" onMount={onMount} options={{
      readOnly,
      ariaLabel: 'Shared code editor',
      accessibilitySupport: 'on',
      automaticLayout: true,
      minimap: { enabled: false },
      fontFamily: 'var(--code-font)',
      fontSize: 14,
      lineHeight: 24,
      padding: { top: 17 },
      scrollBeyondLastLine: false,
      smoothScrolling: true,
      wordWrap: 'on',
    }} loading={<p className="muted editor-loading">Loading editor…</p>} />
  </div>
}

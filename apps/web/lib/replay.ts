import * as Y from 'yjs'
import type { Language } from './api'

export type ReplayNote = {
  id: string
  atMs: number
  language: Language
  body: string
}
export type ReplayManifest = {
  snapshot: string
  afterSeq: number
  startMs: number
  endMs: number
  notes: ReplayNote[]
  canPublish: boolean
}
export type ReplayEdit = {
  seq: number
  atMs: number
  participant: string
  update: string
}
export type ReplayPage = {
  afterSeq: number | null
  edits: ReplayEdit[]
}

function decode(value: string) {
  return Uint8Array.from(atob(value), char => char.charCodeAt(0))
}

export class ReplayDocument {
  private doc = new Y.Doc()
  private cursor = 0
  private readonly snapshot: Uint8Array

  constructor(snapshot: string, private readonly edits: ReplayEdit[]) {
    this.snapshot = decode(snapshot)
    Y.applyUpdate(this.doc, this.snapshot)
  }

  render(atMs: number, language: Language): string {
    if (this.cursor > 0 && this.edits[this.cursor - 1].atMs > atMs) {
      this.doc.destroy()
      this.doc = new Y.Doc()
      this.cursor = 0
      Y.applyUpdate(this.doc, this.snapshot)
    }
    while (this.cursor < this.edits.length && this.edits[this.cursor].atMs <= atMs) {
      Y.applyUpdate(this.doc, decode(this.edits[this.cursor].update))
      this.cursor++
    }
    return this.doc.getText(`code:${language}`).toString()
  }

  destroy() {
    this.doc.destroy()
  }
}

export function elapsed(ms: number) {
  const seconds = Math.floor(Math.max(0, ms) / 1000)
  const minutes = String(Math.floor(seconds / 60)).padStart(2, '0')
  const remainder = String(seconds % 60).padStart(2, '0')
  return `${minutes}:${remainder}`
}

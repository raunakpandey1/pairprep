import { cp, mkdir } from 'node:fs/promises'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
await mkdir('public/monaco', { recursive: true })
await cp(new URL('./min/vs/', `file://${require.resolve('monaco-editor/package.json')}`), 'public/monaco/vs', { recursive: true })

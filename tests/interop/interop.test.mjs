import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import * as decoding from 'lib0/decoding'
import * as encoding from 'lib0/encoding'
import { WebSocket } from 'ws'
import * as Y from 'yjs'
import * as awarenessProtocol from 'y-protocols/awareness'
import * as syncProtocol from 'y-protocols/sync'

const SYNC = 0
const AWARENESS = 1
const secret = randomBytes(32).toString('hex')
const executable = process.env.PAIRPREP_API ?? fileURLToPath(
  new URL('../../services/api/target/debug/pairprep-api', import.meta.url),
)

class Peer {
  doc = new Y.Doc()
  awareness = new awarenessProtocol.Awareness(this.doc)
  synced = false
  uploads = 0
  saved = 0
  resyncs = 0

  constructor(role) {
    this.role = role
    this.doc.on('update', (update, origin) => {
      if (origin !== this && this.synced && this.socket?.readyState === WebSocket.OPEN) {
        this.uploads++
        this.send(SYNC, encoder => syncProtocol.writeUpdate(encoder, update))
      }
    })
  }

  get text() {
    return this.doc.getText('code:plain')
  }

  async connect(address) {
    this.synced = false
    this.uploads = 0
    this.saved = 0
    this.socket = new WebSocket(roomUrl(address, 'alpha', 'alpha', this.role))
    this.socket.on('message', (bytes, binary) => {
      if (!binary) {
        const status = JSON.parse(bytes)
        if (status.type === 'saved') this.saved = status.throughUpload
        if (status.type === 'resync') this.resyncs++
        return
      }
      const decoder = decoding.createDecoder(bytes)
      const type = decoding.readVarUint(decoder)
      if (type === SYNC) {
        const reply = encoding.createEncoder()
        encoding.writeVarUint(reply, SYNC)
        const step = syncProtocol.readSyncMessage(decoder, reply, this.doc, this)
        if (step === syncProtocol.messageYjsSyncStep2) this.synced = true
        if (encoding.length(reply) > 1) {
          this.uploads++
          this.socket.send(encoding.toUint8Array(reply))
        }
      } else if (type === AWARENESS) {
        awarenessProtocol.applyAwarenessUpdate(
          this.awareness, decoding.readVarUint8Array(decoder), this,
        )
      }
    })
    await once(this.socket, 'open')
    this.send(SYNC, encoder => syncProtocol.writeSyncStep1(encoder, this.doc))
    await eventually(() => this.synced, `${this.role} initial sync`)
    if (this.role !== 'observer') {
      await eventually(() => this.saved === 1, `${this.role} reconnect upload acknowledged`)
    }
  }

  send(type, write) {
    const encoder = encoding.createEncoder()
    encoding.writeVarUint(encoder, type)
    write(encoder)
    this.socket.send(encoding.toUint8Array(encoder))
  }

  sendPresence() {
    this.awareness.setLocalState({ name: 'Candidate', cursor: { index: 2 } })
    this.send(AWARENESS, encoder => encoding.writeVarUint8Array(
      encoder, awarenessProtocol.encodeAwarenessUpdate(this.awareness, [this.doc.clientID]),
    ))
  }

  async disconnect() {
    if (!this.socket || this.socket.readyState === WebSocket.CLOSED) return
    const closed = once(this.socket, 'close')
    this.socket.close()
    await closed
  }

  async destroy() {
    await this.disconnect()
    this.awareness.destroy()
    this.doc.destroy()
  }
}

function roomUrl(address, room, ticketRoom, role) {
  const url = new URL(`ws://${address}/rooms/${room}/sync`)
  url.searchParams.set('ticket', `${secret}.${ticketRoom}.${role}`)
  return url
}

async function eventually(check, description) {
  const deadline = Date.now() + 4_000
  while (!check()) {
    assert.ok(Date.now() < deadline, `Timed out waiting for ${description}`)
    await delay(15)
  }
}

async function startServer(t) {
  const server = spawn(executable, {
    env: {
      ...process.env,
      APP_ENV: 'dev',
      PAIRPREP_ADDR: '127.0.0.1:0',
      PAIRPREP_TEST_SECRET: secret,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  t.after(() => stop(server))
  let stdout = ''
  let stderr = ''
  server.stdout.on('data', data => { stdout += data })
  server.stderr.on('data', data => { stderr += data })
  try {
    await eventually(() => stdout.includes('listening on') || server.exitCode !== null, 'server startup')
    const address = stdout.match(/listening on (127\.0\.0\.1:\d+)/)?.[1]
    assert.ok(address, stderr || 'server exited before binding')
    return { server, address }
  } catch (error) {
    throw new Error(`Could not start Phase 0 server: ${stderr}`, { cause: error })
  }
}

async function stop(server) {
  if (server.exitCode !== null || server.signalCode !== null || !server.pid) return
  const exited = once(server, 'exit')
  server.kill('SIGKILL')
  await exited
}

test('PairPrep Yjs ↔ Rust interoperability', { timeout: 30000 }, async t => {
  assert.ok(process.env.DATABASE_URL, 'Set DATABASE_URL to a dedicated local Phase 0 database')
  const first = await startServer(t)
  const marker = randomBytes(5).toString('hex')
  const candidate = new Peer('candidate')
  const interviewer = new Peer('interviewer')
  const observer = new Peer('observer')
  const peers = [candidate, interviewer, observer]
  t.after(() => Promise.all(peers.map(peer => peer.destroy())))

  await t.test('concurrent edits converge and awareness crosses the socket', async () => {
    await Promise.all(peers.map(peer => peer.connect(first.address)))
    assert.match(candidate.text.toString(), /^Phase 0\n/)
    candidate.text.insert(candidate.text.length, ` candidate-${marker}`)
    interviewer.text.insert(interviewer.text.length, ` interviewer-${marker}`)
    await eventually(() => peers.every(peer =>
      peer.text.toString() === candidate.text.toString() &&
      peer.text.toString().includes(`candidate-${marker}`) &&
      peer.text.toString().includes(`interviewer-${marker}`)
    ), 'concurrent edits to converge')
    await eventually(() => [candidate, interviewer].every(peer => peer.saved === peer.uploads), 'save acknowledgments')
    candidate.sendPresence()
    await eventually(() => observer.awareness.getStates().has(candidate.doc.clientID), 'candidate awareness')
    assert.deepEqual(observer.awareness.getStates().get(candidate.doc.clientID), {
      name: 'Candidate',
      cursor: { index: 2 },
    })
  })

  await t.test('observer can sync normally and recover after a rejected local edit', async () => {
    assert.equal(observer.resyncs, 0)
    const baseline = candidate.text.toString()
    observer.text.insert(observer.text.length, ` rejected-${marker}`)
    await eventually(() => observer.resyncs === 1, 'read-only resync notice')
    assert.equal(observer.saved, 0)
    assert.equal(candidate.text.toString(), baseline)
    await observer.destroy()

    const freshObserver = new Peer('observer')
    peers.push(freshObserver)
    await freshObserver.connect(first.address)
    assert.equal(freshObserver.text.toString(), baseline)
    assert.equal(freshObserver.resyncs, 0)
  })

  await t.test('room-scoped ticket is denied by a different room', async () => {
    const client = new WebSocket(roomUrl(first.address, 'beta', 'alpha', 'observer'))
    client.on('error', () => {})
    const [, response] = await once(client, 'unexpected-response')
    assert.equal(response.statusCode, 403)
    response.resume()
    client.terminate()
  })

  await t.test('reconnect saves offline changes and acknowledges each upload', async () => {
    await candidate.disconnect()
    candidate.text.insert(candidate.text.length, ` offline-${marker}`)
    await candidate.connect(first.address)
    candidate.text.insert(candidate.text.length, ` recent-${marker}`)
    await eventually(() => candidate.uploads >= 2 && candidate.saved === candidate.uploads, 'all uploaded changes saved')
    await eventually(() => interviewer.text.toString() === candidate.text.toString(), 'offline edit received by peer')
    assert.match(interviewer.text.toString(), new RegExp(`offline-${marker} recent-${marker}`))
  })

  await t.test('a fresh client gets acknowledged edits after a server restart', async () => {
    const expected = candidate.text.toString()
    await Promise.all(peers.map(peer => peer.disconnect()))
    await stop(first.server)
    const second = await startServer(t)
    const newcomer = new Peer('observer')
    peers.push(newcomer)
    await newcomer.connect(second.address)
    assert.equal(newcomer.text.toString(), expected)
    assert.equal(newcomer.resyncs, 0)
  })
})

test('a room, paginated replay, and feedback survive an API restart', { timeout: 30000 }, async t => {
  const first = await startServer(t)
  const suffix = randomBytes(6).toString('hex')
  async function request(address, path, input, cookie) {
    const response = await fetch(`http://${address}${path}`, {
      method: input === undefined ? 'GET' : 'POST',
      headers: {
        ...(input === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(cookie ? { Cookie: cookie } : {}),
      },
      body: input === undefined ? undefined : JSON.stringify(input),
    })
    assert.ok(response.ok, `${path} returned ${response.status}`)
    return response
  }
  async function signup(username) {
    const response = await request(first.address, '/signup', { username, password: 'local-test-password' })
    return response.headers.get('set-cookie').split(';')[0]
  }
  const hostCookie = await signup(`host-${suffix}`)
  const guestCookie = await signup(`guest-${suffix}`)
  const room = await (await request(first.address, '/rooms', {}, hostCookie)).json()
  const base = `/rooms/${room.id}`
  const guest = await (await request(first.address, `${base}/join`, { name: 'Test Partner' }, guestCookie)).json()
  const action = `${base}/control?ticket=${room.ticket}`
  await request(first.address, action, { action: 'admit' })
  const title = 'Restart practice'
  await request(first.address, action, { action: 'question', title, body: 'Show your approach.', url: '' })
  for (let i = 0; i < 50; i++) {
    await request(first.address, action, { action: 'insertQuestion', title, body: 'Show your approach.', url: '' })
  }
  await request(first.address, action, { action: 'end' })
  await request(first.address, action, { action: 'feedback', text: 'Explain the invariant.' })
  const before = await (await request(first.address, `${base}/replay?ticket=${room.ticket}`)).json()
  await request(first.address, `${base}/replay/feedback?ticket=${room.ticket}`, {
    atMs: before.startMs, body: 'Read the initial prompt.', language: 'plain',
  })
  await stop(first.server)

  const second = await startServer(t)
  const history = await (await request(second.address, '/rooms', undefined, guestCookie)).json()
  assert.ok(history.rooms.some(saved => saved.id === room.id))
  const report = await (await request(second.address, `${base}/report?ticket=${guest.ticket}`)).json()
  assert.equal(report.room.questionTitle, title)
  assert.equal(report.feedback, 'Explain the invariant.')
  assert.ok(report.room.joinCode === null || /^[A-Z2-9]{6}$/.test(report.room.joinCode))
  assert.ok(report.drafts.plain.startsWith('Restart practice\nShow your approach.\n\n'))
  assert.equal(report.drafts.python, undefined)
  const manifest = await (await request(second.address, `${base}/replay?ticket=${guest.ticket}`)).json()
  assert.equal(manifest.notes[0].body, 'Read the initial prompt.')
  assert.equal(manifest.canPublish, false)
  const doc = new Y.Doc()
  t.after(() => doc.destroy())
  Y.applyUpdate(doc, Buffer.from(manifest.snapshot, 'base64'))
  assert.equal(doc.getText('code:plain').toString(), '')
  const updatesUrl = `${base}/replay/updates?ticket=${guest.ticket}&after=`
  const firstPage = await (await request(second.address, updatesUrl + manifest.afterSeq)).json()
  assert.equal(firstPage.edits.length, 48)
  assert.equal(firstPage.afterSeq, firstPage.edits.at(-1).seq)
  const lastPage = await (await request(second.address, updatesUrl + firstPage.afterSeq)).json()
  assert.equal(lastPage.edits.length, 2)
  assert.equal(lastPage.afterSeq, null)
  for (const edit of [...firstPage.edits, ...lastPage.edits]) {
    Y.applyUpdate(doc, Buffer.from(edit.update, 'base64'))
  }
  assert.equal(doc.getText('code:plain').toString(), report.drafts.plain)

})

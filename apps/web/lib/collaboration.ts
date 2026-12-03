import { api } from './api'
import * as decoding from 'lib0/decoding'
import * as encoding from 'lib0/encoding'
import * as Y from 'yjs'
import * as awarenessProtocol from 'y-protocols/awareness'
import * as syncProtocol from 'y-protocols/sync'
import type { Access, RoomState } from './api'

export type ConnectionStatus = 'Connecting' | 'Reconnecting' | 'Waiting' | 'Saving' | 'Saved' | 'Live' | 'Closed'
export type Collaboration = { doc: Y.Doc; awareness: awarenessProtocol.Awareness }

type OnChange = {
  onDocument: (document: Collaboration) => void
  onRoom: (room: RoomState) => void
  onWaiting: (ended: boolean) => void
  onStatus: (status: ConnectionStatus) => void
}

export function connectRoom(id: string, access: Access, change: OnChange) {
  let socket: WebSocket | undefined
  let retry: ReturnType<typeof setTimeout> | undefined
  let disposed = false
  let ended = false
  let connectedOnce = false
  let room: RoomState | undefined
  let waiting = false
  let collaboration = newDocument()
  let requestedSync = false
  let synced = false
  let uploaded = 0
  let acknowledged = 0
  let editorCanWrite = false
  const remote = {}
  const sendPresence = setInterval(broadcastPresence, 5_000)

  const socketTickets = process.env.NEXT_PUBLIC_PAIRPREP_SOCKET_TICKETS === '1'
  const roomPath = `/rooms/${encodeURIComponent(id)}`
  const endpoint = new URL(roomPath + '/sync', process.env.NEXT_PUBLIC_PAIRPREP_WS ?? 'ws://127.0.0.1:3001')
  if (!socketTickets) endpoint.searchParams.set('ticket', access.ticket)

  function newDocument(): Collaboration {
    const doc = new Y.Doc()
    const awareness = new awarenessProtocol.Awareness(doc)
    doc.on('update', (update, origin) => {
      if (origin === remote || !editorCanWrite) return
      if (isOpen() && synced) writeSync(syncProtocol.writeUpdate, update)
    })
    awareness.on('update', ({ added, updated }: { added: number[]; updated: number[] }, origin: unknown) => {
      if (origin !== remote && [...added, ...updated].includes(doc.clientID)) broadcastPresence()
    })
    return { doc, awareness }
  }

  function publishStatus() {
    if (ended) change.onStatus('Closed')
    else if (!isOpen()) change.onStatus(connectedOnce ? 'Reconnecting' : 'Connecting')
    else if (waiting) change.onStatus('Waiting')
    else if (!room) change.onStatus('Connecting')
    else if (!synced) change.onStatus('Connecting')
    else if (!editorCanWrite) change.onStatus('Live')
    else change.onStatus(uploaded > 0 && uploaded === acknowledged ? 'Saved' : 'Saving')
  }

  function isOpen() {
    return socket?.readyState === WebSocket.OPEN
  }

  function writeSync(write: (encoder: encoding.Encoder, bytes: Uint8Array) => void, bytes: Uint8Array) {
    if (!isOpen()) return
    const encoder = encoding.createEncoder()
    encoding.writeVarUint(encoder, 0)
    write(encoder, bytes)
    uploaded++
    socket!.send(encoding.toUint8Array(encoder))
    publishStatus()
  }

  function requestSync() {
    if (requestedSync || !isOpen()) return
    requestedSync = true
    const request = encoding.createEncoder()
    encoding.writeVarUint(request, 0)
    syncProtocol.writeSyncStep1(request, collaboration.doc)
    socket!.send(encoding.toUint8Array(request))
  }

  function broadcastPresence() {
    if (!isOpen() || !synced) return
    const { doc, awareness } = collaboration
    if (!awareness.getLocalState()) return
    const encoder = encoding.createEncoder()
    encoding.writeVarUint(encoder, 1)
    encoding.writeVarUint8Array(encoder, awarenessProtocol.encodeAwarenessUpdate(awareness, [doc.clientID]))
    socket!.send(encoding.toUint8Array(encoder))
  }

  function replaceDocument() {
    collaboration.doc.destroy()
    collaboration = newDocument()
    change.onDocument(collaboration)
  }

  async function open() {
    if (disposed || ended) return
    requestedSync = false
    synced = false
    uploaded = 0
    acknowledged = 0
    if (socketTickets) {
      try {
        const { token } = await api<{ token: string }>(
          `${roomPath}/socket-ticket?ticket=${encodeURIComponent(access.ticket)}`, {},
        )
        if (disposed || ended) return
        endpoint.searchParams.set('ws_token', token)
      } catch {
        if (!disposed && !ended) {
          publishStatus()
          retry = setTimeout(open, 1000)
        }
        return
      }
    }
    const current = new WebSocket(endpoint)
    current.binaryType = 'arraybuffer'
    socket = current
    publishStatus()

    current.onmessage = ({ data }) => {
      if (socket !== current || disposed) return
      if (typeof data === 'string') {
        const message = JSON.parse(data)
        if (message.type === 'waiting') {
          waiting = true
          ended = message.ended === true
          change.onWaiting(ended)
          if (ended) current.close()
        } else if (message.type === 'room') {
          waiting = false
          const previous = room
          room = message.room as RoomState
          editorCanWrite = access.role === 'candidate' || room.coedit
          change.onRoom(room)
          if (room.endedAt) {
            ended = true
            current.close()
          } else if (access.role === 'interviewer' && previous && previous.coedit !== room.coedit) {
            replaceDocument()
            if (requestedSync) current.close()
            else requestSync()
          } else if (access.role === 'interviewer' || room.admitted) requestSync()
        } else if (message.type === 'saved') {
          acknowledged = message.throughUpload
        } else if (message.type === 'resync') {
          replaceDocument()
          current.close()
        } else if (message.type === 'peerLeft') {
          awarenessProtocol.removeAwarenessStates(collaboration.awareness, [message.id], remote)
        }
        publishStatus()
        return
      }
      const decoder = decoding.createDecoder(new Uint8Array(data))
      const type = decoding.readVarUint(decoder)
      if (type === 0) {
        const reply = encoding.createEncoder()
        encoding.writeVarUint(reply, 0)
        const step = syncProtocol.readSyncMessage(decoder, reply, collaboration.doc, remote)
        if (step === syncProtocol.messageYjsSyncStep2) {
          synced = true
          connectedOnce = true
          const name = access.role === 'interviewer' ? 'Interviewer' : room?.guestName ?? 'Candidate'
          collaboration.awareness.setLocalStateField('user', { name })
        }
        if (encoding.length(reply) > 1 && editorCanWrite) {
          uploaded++
          current.send(encoding.toUint8Array(reply))
        }
        publishStatus()
      } else if (type === 1) {
        awarenessProtocol.applyAwarenessUpdate(collaboration.awareness, decoding.readVarUint8Array(decoder), remote)
      }
    }
    current.onclose = () => {
      if (socket !== current || disposed) return
      const { doc, awareness } = collaboration
      const otherPeers = [...awareness.getStates().keys()].filter(id => id !== doc.clientID)
      awarenessProtocol.removeAwarenessStates(awareness, otherPeers, remote)
      publishStatus()
      if (!ended) retry = setTimeout(open, 350)
    }
  }

  change.onDocument(collaboration)
  open()
  return () => {
    disposed = true
    clearInterval(sendPresence)
    clearTimeout(retry)
    socket?.close()
    collaboration.doc.destroy()
  }
}

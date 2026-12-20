import { tr } from './i18n'
import { useEffect, useRef, useState } from 'react'
import type { NearbyState } from './model'
import { NearbyAudio } from './nearbyAudio'

export type Peer = { id: string; name: string; kind: 'device' | 'agent' }
type Call = { peer: Peer; phase: 'incoming' | 'ringing' | 'connected'; since: number }
type Line = { question: string; answer?: string }
type State = {
  online: boolean
  peers: Peer[]
  call?: Call
  muted: boolean
  ready: boolean
  lines: Line[]
  waiting: boolean
  info?: string
  error?: string
}
const idle = { online: false, peers: [], muted: false, ready: false, lines: [], waiting: false }

function join(url: string, pin: string, name: string, update: (state: State) => void) {
  const socket = new WebSocket(url)
  socket.binaryType = 'arraybuffer'
  let state: State = idle
  let audio: NearbyAudio | undefined
  let disposed = false
  let failed = ''
  function patch(values: Partial<State>) {
    state = { ...state, ...values }
    if (!disposed) update(state)
  }
  function send(type: string, fields = {}) {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type, ...fields }))
  }
  function finish(info = '', error = '') {
    audio?.close()
    audio = undefined
    if (state.call?.peer.kind === 'agent') window.speechSynthesis?.cancel()
    patch({ call: undefined, muted: false, ready: false, waiting: false, lines: [], info, error })
  }
  function end() {
    if (!state.call) return
    send(state.call.phase === 'incoming' ? 'reject' : 'hangup')
    finish(tr('通话已结束', 'Call ended'))
  }
  function prepare(peer: Peer) {
    if (peer.kind === 'agent') return true
    try {
      if (!navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode) throw Error()
      audio = new NearbyAudio()
      return true
    } catch {
      end()
      patch({
        error: tr(
          '当前浏览器无法使用音频，请用新版 Chrome 或 Safari 在本机打开工作台。',
          'This browser cannot play audio. Open the local workbench in a recent version of Chrome or Safari.',
        ),
      })
      return false
    }
  }
  function dial(peer: Peer) {
    if (!state.online || state.call || !prepare(peer)) return
    patch({ call: { peer, phase: 'ringing', since: Date.now() }, error: '', info: '' })
    send('call', { to: peer.id })
  }
  function accept() {
    if (state.call?.phase !== 'incoming' || !prepare(state.call.peer)) return
    patch({ call: { ...state.call, phase: 'ringing' } })
    send('accept')
  }
  function mute() {
    if (!audio) return
    audio.mute(!state.muted)
    patch({ muted: !state.muted })
  }
  function ask(text: string) {
    if (!text || state.waiting || state.call?.phase !== 'connected' || state.call.peer.kind !== 'agent')
      return
    window.speechSynthesis?.cancel()
    patch({ lines: [...state.lines, { question: text }], waiting: true, error: '' })
    send('ask', { text })
  }
  socket.onopen = () => send('join', { name, pin })
  socket.onmessage = ({ data }) => {
    if (disposed) return
    if (data instanceof ArrayBuffer) {
      if (state.call?.phase === 'connected') audio?.play(data)
      return
    }
    const message = JSON.parse(data)
    const { peer, type } = message
    switch (type) {
      case 'welcome':
      case 'peers':
        patch({ online: true, peers: message.peers })
        break
      case 'incoming':
        if (state.call) {
          send('reject')
          break
        }
        patch({ call: { phase: 'incoming', peer, since: Date.now() }, error: '', info: '' })
        break
      case 'connected': {
        if (state.call?.phase !== 'ringing' || state.call.peer.id !== peer.id) {
          send('hangup')
          break
        }
        patch({ call: { phase: 'connected', peer, since: Date.now() } })
        const current = audio
        if (peer.kind === 'agent') break
        if (!current) {
          end()
          break
        }
        const lost = () => {
          if (audio !== current) return
          send('hangup')
          finish(
            '',
            tr(
              '无法使用麦克风。请检查浏览器权限与输入设备，然后重新呼叫。',
              'Microphone unavailable. Check browser permissions and the input device, then call again.',
            ),
          )
        }
        void current
          .start(socket, lost)
          .then(() => {
            if (audio === current) patch({ ready: true })
          })
          .catch(lost)
        break
      }
      case 'answer':
        if (state.waiting) {
          const lines = state.lines.slice()
          lines[lines.length - 1] = { ...lines[lines.length - 1], answer: message.text }
          patch({ lines, waiting: false })
        }
        break
      case 'ended':
        if (state.call) finish(message.reason || tr('通话已结束', 'Call ended'))
        break
      case 'error':
        if (!state.online) failed = message.message
        if (state.call && state.call.phase !== 'connected') finish('', message.message)
        else patch({ error: message.message, waiting: false })
    }
  }
  function disconnect() {
    socket.close()
    finish()
    patch({
      ...idle,
      error:
        failed ||
        tr(
          '桌面通话连接已断开，请检查工作台并重新连接。',
          'Desktop disconnected. Check the workbench and reconnect.',
        ),
    })
  }
  socket.onclose = disconnect
  const leave = () => {
    disposed = true
    window.removeEventListener('pagehide', leave)
    socket.onclose = socket.onmessage = socket.onopen = null
    socket.close()
    finish()
  }
  window.addEventListener('pagehide', leave)
  return { dial, accept, mute, end, ask, leave }
}

export function useNearby(room?: NearbyState) {
  const [state, setState] = useState<State>(idle)
  const [attempt, retry] = useState(0)
  const client = useRef<ReturnType<typeof join> | null>(null)
  const { desktopUrl, desktopToken, name } = room?.active
    ? room
    : { desktopUrl: '', desktopToken: '', name: '' }
  useEffect(() => {
    setState(idle)
    if (!desktopUrl || !desktopToken) return
    const connection = join(desktopUrl, desktopToken, name, setState)
    client.current = connection
    return () => {
      client.current = null
      connection.leave()
    }
  }, [desktopUrl, desktopToken, name, attempt])
  return { ...state, client: client.current, reconnect: () => retry((n) => n + 1) }
}
export type Phone = ReturnType<typeof useNearby>

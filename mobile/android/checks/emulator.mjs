// Interactive fixture. Only runs against a named Android emulator, with loopback listeners.
import { execFileSync } from 'node:child_process'
import { createInterface } from 'node:readline'
import { WebSocket } from 'ws'
import { createNearby } from '../../../server/nearby.mjs'

const serial = process.argv[2]
if (!/^emulator-\d{4,5}$/.test(serial || '')) throw Error('Expected an emulator serial')
const hub = createNearby(
  { askAgent: async ({ text }) => '离线测试已收到：' + text },
  { address: '127.0.0.1', advertise: false, emulator: true },
)
const session = await hub.start({ name: '离线设备', agent: { id: 'fixture', name: '离线测试伙伴' } })
if (!session.url.startsWith('aihook://join?host=10.0.2.2&') || session.advertising)
  throw Error('Unexpected host')
const desktop = new WebSocket(session.desktopUrl, { origin: 'http://127.0.0.1' })
const send = (type, params) => desktop.send(JSON.stringify({ type, ...params }))
desktop.on('open', () => send('join', { name: '离线设备', pin: session.desktopToken }))
let peer, frames = 0, playback
desktop.on('message', (payload, binary) => {
  if (binary) {
    if (payload.length !== 1280) throw Error('Unexpected frame size')
    if (++frames === 1 || frames % 100 === 0) console.log('Received 40ms frames:', frames)
    return
  }
  const msg = JSON.parse(payload)
  console.log('Desktop received:', msg.type)
  if (msg.peers) peer = msg.peers.find(p => p.kind === 'device')
  if (msg.type === 'incoming') send('accept')
  if (msg.type === 'connected') {
    frames = 0
    playback = setInterval(() => desktop.send(Buffer.alloc(1280)), 40)
  }
  if (msg.type === 'ended') clearInterval(playback)
})
function invite() {
  execFileSync(process.env.ANDROID_HOME + '/platform-tools/adb', [
    '-s', serial, 'shell', 'am', 'start', '-W', '-a', 'android.intent.action.VIEW',
    '-d', "'" + session.url + "'", 'io.aihook.nearby',
  ], { stdio: 'ignore' })
}
async function close() {
  clearInterval(playback)
  await hub.stop()
  process.exit(0)
}
invite()
console.log('Commands: invite, call, hangup, frames, exit')
const input = createInterface({ input: process.stdin })
input.on('line', cmd => {
  if (cmd === 'invite') invite()
  if (cmd === 'call' && peer) send('call', { to: peer.id })
  if (cmd === 'hangup') send('hangup')
  if (cmd === 'frames') console.log('Received frames:', frames)
  if (cmd === 'exit') close()
})
input.on('close', close)
process.on('SIGINT', close)
setTimeout(close, 10 * 60 * 1000)

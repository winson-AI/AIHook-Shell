import { execFile, spawn } from 'node:child_process'
import {
  createPrivateKey,
  generateKeyPairSync,
  randomBytes,
  randomInt,
  randomUUID,
  timingSafeEqual,
  X509Certificate,
} from 'node:crypto'
import { createServer as http } from 'node:http'
import { createServer as https } from 'node:https'
import { BlockList } from 'node:net'
import { devNull, networkInterfaces } from 'node:os'
import { promisify } from 'node:util'
import { WebSocket, WebSocketServer } from 'ws'
import { HarmonyUsbError, openHarmonyUsb } from './harmony-usb.mjs'
import { quotaError, quotaMessage, quotaNotice } from './quota.mjs'

const loopback = '127.0.0.1'
const lifetime = 15 * 60_000
const localOrigin = /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d{1,5})?$/
const run = promisify(execFile)

async function wifiInterface() {
  const interfaces = Object.entries(networkInterfaces())
  if (process.platform === 'darwin') {
    const preferred = await run('/usr/sbin/networksetup', ['-listallhardwareports'], {
      env: {},
      timeout: 2000,
    })
      .then(({ stdout }) => stdout.match(/Hardware Port: Wi-Fi\s+Device: (en\d+)/)?.[1])
      .catch(() => undefined)
    interfaces.sort(([a], [b]) => Number(b === preferred) - Number(a === preferred))
  }
  for (const [iface, addresses] of interfaces) {
    if (!/^(?:en\d+|wl\w+|eth\d+|wi-fi|ethernet)$/i.test(iface)) continue
    for (const { address, internal, family, cidr } of addresses || []) {
      if (internal || family !== 'IPv4' || !cidr) continue
      if (/^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.)/.test(address))
        return { address, iface, prefix: Number(cidr.split('/')[1]) }
    }
  }
  throw Error('请将电脑和手机连接至同一个 Wi-Fi，再开启附近通话')
}

export function nearbyOpenSSL(platform, configured) {
  // Never search PATH or use drive-relative or network paths on Windows.
  if (platform === 'win32') {
    if (/^[A-Za-z]:[\\/].+\.exe$/i.test(configured || '')) return configured
  } else {
    if (!configured) return '/usr/bin/openssl'
    if (configured.startsWith('/')) return configured
  }
  throw Error('请将 AIHOOK_OPENSSL 设置为可信 OpenSSL 3 或更高版本的可执行文件绝对路径')
}

async function certificate(address, executable) {
  // macOS ships LibreSSL. Elsewhere Node's stdin socket cannot be reopened via
  // /dev/stdin. An empty OpenSSL config prevents default_keyfile from writing a
  // key to disk, so req returns both PEM blocks through its private stdout pipe.
  const mac = process.platform === 'darwin' && executable === '/usr/bin/openssl'
  const key = mac && generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey
    .export({ type: 'pkcs8', format: 'pem' })
  const keyArgs = mac
    ? ['-key', '/dev/stdin']
    : ['-config', devNull, '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-noenc']
  const request = run(
    executable,
    [
      'req',
      '-new',
      '-x509',
      ...keyArgs,
      '-days',
      '1',
      '-sha256',
      '-subj',
      '/CN=AIHook',
      '-addext',
      'subjectAltName=IP:' + address,
      '-addext',
      'basicConstraints=critical,CA:FALSE',
      '-addext',
      'keyUsage=critical,digitalSignature',
      '-addext',
      'extendedKeyUsage=serverAuth',
    ],
    { env: {}, timeout: 5000, maxBuffer: 16_384, windowsHide: true },
  )
  if (key) {
    request.child.stdin.on('error', () => {}) // execFile handles early exits.
    request.child.stdin.end(key)
  }
  const { stdout } = await request
  const cert = new X509Certificate(stdout)
  const fp = cert.fingerprint256.replaceAll(':', '').toLowerCase()
  return {
    key: key || createPrivateKey(stdout).export({ type: 'pkcs8', format: 'pem' }),
    cert: cert.toString(),
    fp,
  }
}

function announce({ iface, address }, port, fp) {
  const child = spawn(
    '/usr/bin/dns-sd',
    [
      ...(iface ? ['-i', iface] : ['-lo']),
      '-R',
      'AIHook-' + fp.slice(-8).toUpperCase(),
      '_aihook._tcp.',
      'local.',
      String(port),
      'fp=' + fp,
      'addr=' + address,
    ],
    { stdio: 'ignore', env: {} },
  )
  child.on('error', () => {}) // QR pairing remains available without Bonjour.
  const stop = () => child.kill()
  process.once('exit', stop)
  child.once('close', () => process.off('exit', stop))
  return child
}

function label(input, fallback, max = 24) {
  if (typeof input !== 'string') return fallback
  return (
    input
      .replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, '')
      .trim()
      .slice(0, max)
      .toWellFormed() || fallback
  )
}

function pinVerifier(expected) {
  const secret = Buffer.from(expected)
  const failures = []
  return (ip, pin) => {
    while (failures[0]?.time < Date.now() - 60_000) failures.shift()
    if (failures.length >= 20 || failures.filter((f) => f.ip === ip).length >= 5)
      return '尝试次数过多，请一分钟后再试'
    if (typeof pin === 'string') {
      const input = Buffer.from(pin)
      if (input.length === secret.length && timingSafeEqual(input, secret)) return
    }
    failures.push({ ip, time: Date.now() })
    return '配对码错误，请重新查看邀请'
  }
}

function send(peer, message) {
  const ws = peer?.ws
  if (ws?.readyState !== WebSocket.OPEN) return
  if (ws.bufferedAmount > 128_000) return ws.terminate()
  ws.send(JSON.stringify(message))
}

function error(peer, message) {
  send(peer, { type: 'error', message })
}

function end(call, reason) {
  if (!call) return
  clearTimeout(call.timer)
  call.request?.abort()
  for (const peer of [call.from, call.to]) {
    if (call.connected && call.to.ws) peer.audioGraceUntil = Date.now() + 200
    peer.call = null
    send(peer, { type: 'ended', reason })
  }
}

function connect(call) {
  clearTimeout(call.timer)
  call.connected = true
  send(call.from, { type: 'connected', peer: call.to.profile })
  send(call.to, { type: 'connected', peer: call.from.profile })
}

function relay(peer, frame) {
  const call = peer.call
  // The remote microphone may still be sending when hangup crosses the network.
  if (!call && Date.now() < peer.audioGraceUntil) return
  if (!call?.connected || !call.to.ws) return error(peer, '仅允许在已接通的设备通话中发送语音')
  if (frame.length < 640 || frame.length > 2560 || frame.length % 2)
    return error(peer, '语音帧需要 20 至 80 毫秒的单声道 PCM')
  const target = peer === call.from ? call.to : call.from
  if (target.ws.readyState === WebSocket.OPEN && target.ws.bufferedAmount < 16_000) target.ws.send(frame)
}

function room({ info, askAgent, stop, ringMs, joinMs }) {
  const peers = new Map()
  const verifyPhone = pinVerifier(info.pin)
  const verifyDesktop = pinVerifier(info.desktopToken)
  let questions = 0
  if (info.agent) {
    const id = randomUUID()
    peers.set(id, { profile: { id, name: info.agent.name, kind: 'agent' } })
  }

  const roster = (peer) => [...peers.values()].filter((p) => p !== peer).map((p) => p.profile)
  function deviceName(desktop, name) {
    const base = desktop ? info.name : label(name, '附近设备')
    const taken = new Set(roster().map((p) => p.name))
    if (!desktop) taken.add(info.name)
    let unique = base
    for (let n = 2; taken.has(unique); n++) {
      const suffix = ' (' + n + ')'
      unique = base.slice(0, 24 - suffix.length).toWellFormed() + suffix
    }
    return unique
  }
  function publish(except) {
    for (const peer of peers.values()) {
      if (peer.ws && peer !== except) send(peer, { type: 'peers', peers: roster(peer) })
    }
  }

  async function ask(peer, text) {
    const call = peer.call
    if (!call?.connected || call.to.ws) return error(peer, '请先接通智能体')
    if (call.request) return error(peer, '请等待上一条回复')
    if (typeof text !== 'string' || !text.trim() || text.length > 1200)
      return error(peer, '请输入 1 至 1200 字的问题')
    if (questions >= 30) return error(peer, '本次共享最多提问 30 次')
    questions++
    const controller = new AbortController()
    call.request = controller
    try {
      const answer = await askAgent({ id: info.agent.id, text: text.trim(), signal: controller.signal })
      if (quotaNotice(answer)) throw Error(quotaMessage)
      if (typeof answer !== 'string' || !answer.trim()) throw Error()
      if (!controller.signal.aborted) send(peer, { type: 'answer', text: answer.slice(0, 6000) })
    } catch (err) {
      if (err?.message === quotaMessage || quotaError(err)) {
        end(peer.call, quotaMessage)
        void stop()
      } else if (!controller.signal.aborted) error(peer, '智能体暂时无法回复，请在电脑上检查连接')
    } finally {
      call.request = null
    }
  }

  function control(peer, message) {
    const call = peer.call
    switch (message?.type) {
      case 'call': {
        const other = peers.get(message.to)
        if (!other || other === peer) return error(peer, '未找到可呼叫的对象')
        if (call || other.call) return error(peer, '已有通话进行中')
        const next = { from: peer, to: other, connected: false }
        peer.call = other.call = next
        send(peer, { type: 'ringing', peer: other.profile })
        if (!other.ws) return connect(next)
        send(other, { type: 'incoming', peer: peer.profile })
        next.timer = setTimeout(() => end(next, '无人接听'), ringMs)
        return
      }
      case 'accept':
      case 'reject':
        if (call?.to !== peer || call.connected) return error(peer, '没有待接听的来电')
        if (message.type === 'accept') connect(call)
        else end(call, '已拒绝来电')
        return
      case 'hangup':
        return end(call, '通话已结束')
      case 'ask':
        return void ask(peer, message.text)
      default:
        return error(peer, '不支持的操作')
    }
  }

  function attach(ws, ip, desktop) {
    const peer = { ws, desktop }
    const timer = setTimeout(() => ws.terminate(), joinMs)
    let since = Date.now(),
      bytes = 0,
      count = 0
    ws.on('error', () => ws.terminate())
    ws.on('close', () => {
      clearTimeout(timer)
      if (!peer.profile) return
      peers.delete(peer.profile.id)
      end(peer.call, '对方已离线')
      publish()
    })
    ws.on('message', (data, binary) => {
      if (ws.readyState !== WebSocket.OPEN) return
      if (Date.now() >= info.expiresAt) return void stop()
      if (Date.now() - since >= 1000) {
        since = Date.now()
        bytes = count = 0
      }
      if (++count > 90 || (bytes += data.length) > 64_000) return ws.close(1008, 'Rate limit')
      if (binary && peer.profile) return relay(peer, data)
      let message
      try {
        if (!binary) message = JSON.parse(data.toString())
      } catch {}
      if (peer.profile) return control(peer, message)
      const denial = (desktop ? verifyDesktop : verifyPhone)(
        ip,
        message?.type === 'join' ? message.pin : null,
      )
      if (denial || peers.size >= 10) {
        error(peer, denial || '附近通话人数已满')
        return ws.close(1008)
      }
      clearTimeout(timer)
      const id = randomUUID()
      const name = deviceName(desktop, message.name)
      peer.profile = { id, name, kind: 'device' }
      peers.set(id, peer)
      send(peer, { type: 'welcome', id, peers: roster(peer), invite: info.url })
      publish(peer)
    })
  }

  return {
    attach,
    expired() {
      // A wall-clock check also handles a Mac resuming from sleep.
      if (Date.now() < info.expiresAt) return false
      void stop()
      return true
    },
    clients: () => [...peers.values()].filter((p) => p.ws && !p.desktop).length,
    close() {
      for (const peer of peers.values()) end(peer.call, '附近共享已结束')
      peers.clear()
    },
  }
}

function transport(network, credentials, calls) {
  const allowed = new BlockList()
  allowed.addSubnet(network.address, network.prefix)
  const sockets = new Set()
  const hub = new WebSocketServer({
    noServer: true,
    perMessageDeflate: false,
    maxPayload: 8192,
    maxBufferedChunks: 128,
    maxFragments: 64,
  })
  const limits = { headersTimeout: 5000, requestTimeout: 5000, connectionsCheckingInterval: 1000 }
  const phone = https({ ...limits, ...credentials, handshakeTimeout: 5000, minVersion: 'TLSv1.2' })
  const desktop = http(limits)
  const heartbeat = setInterval(() => {
    if (calls.expired()) return
    for (const ws of hub.clients) {
      if (ws.awaitingPong) ws.terminate()
      else if (ws.readyState === WebSocket.OPEN) {
        ws.awaitingPong = true
        ws.ping()
      }
    }
  }, 15_000)

  async function listen(server, host) {
    const local = server === desktop
    server.maxConnections = local ? 8 : 32
    server.on('connection', (socket) => {
      sockets.add(socket)
      socket.once('close', () => sockets.delete(socket))
      if (calls.expired() || (!local && !allowed.check(socket.remoteAddress))) socket.destroy()
    })
    server.on('request', (_, res) => res.writeHead(404, { Connection: 'close' }).end())
    server.on('upgrade', (req, socket, head) => {
      const expected = (local ? loopback : network.host) + ':' + socket.localPort
      const { origin } = req.headers
      const valid = local
        ? localOrigin.test(origin)
        : origin === undefined || origin === 'https://' + expected
      if (!valid || req.headers.host !== expected || req.url !== '/nearby') {
        socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
        return
      }
      hub.handleUpgrade(req, socket, head, (ws) => {
        ws.on('pong', () => {
          ws.awaitingPong = false
        })
        calls.attach(ws, socket.remoteAddress, local)
      })
    })
    await new Promise((resolve, reject) => server.once('error', reject).listen(0, host, resolve))
    return server.address().port
  }
  return {
    phone: () => listen(phone, network.address),
    desktop: () => listen(desktop, loopback),
    async close() {
      clearInterval(heartbeat)
      calls.close()
      for (const ws of hub.clients) ws.terminate()
      hub.close()
      for (const socket of sockets) socket.destroy()
      await Promise.all([phone, desktop].map((server) => new Promise((resolve) => server.close(resolve))))
    },
  }
}

export function createNearby(
  { askAgent } = {},
  {
    address,
    advertise = true,
    emulator = false,
    lifetimeMs = lifetime,
    ringMs = 30_000,
    joinMs = 7000,
    hdc,
    usbPort,
  } = {},
) {
  let active
  let queue = Promise.resolve()
  function serialize(action) {
    const result = queue.then(action)
    queue = result.catch(() => {})
    return result
  }
  function state() {
    if (!active || active.calls.expired()) return { active: false }
    return {
      ...active.info,
      clients: active.calls.clients(),
      advertising: !!active.ad?.pid && active.ad.exitCode === null && !active.ad.signalCode,
    }
  }
  async function close(session) {
    if (!session || active !== session) return
    active = undefined
    clearTimeout(session.timer)
    session.ad?.kill()
    await Promise.all([session.server.close(), session.usb?.close()])
  }
  async function open({ name, agent, harmonyUsb = false } = {}) {
    if (active) throw Error('请先结束当前附近共享')
    if (typeof harmonyUsb !== 'boolean') throw Error('请选择 Wi-Fi 或鸿蒙 USB 通话')
    if (harmonyUsb && address === loopback && !hdc) throw Error('USB 回环测试需要模拟 HDC')
    if (agent && (!agent.id || typeof askAgent !== 'function')) throw Error('未找到可共享的智能体')
    if ((address !== undefined || emulator || advertise === 'local') && address !== loopback)
      throw Error('测试地址仅允许回环地址')
    const network =
      harmonyUsb || address === loopback ? { address: loopback, prefix: 32 } : await wifiInterface()
    // The Android emulator maps this host to the Mac's loopback. Never bind to the alias.
    network.host = emulator && !harmonyUsb ? '10.0.2.2' : network.address
    const executable = nearbyOpenSSL(process.platform, process.env.AIHOOK_OPENSSL)
    const { key, cert, fp } = await certificate(network.host, executable).catch(() => {
      throw Error('无法生成临时通话证书，请检查系统 OpenSSL 或 AIHOOK_OPENSSL 配置')
    })
    const info = {
      active: true,
      name: label(name, 'AIHook 桌面'),
      pin: String(randomInt(1_000_000)).padStart(6, '0'),
      desktopToken: randomBytes(32).toString('hex'),
      fp,
      expiresAt: Date.now() + Math.min(lifetimeMs, lifetime),
      ...(harmonyUsb && { harmonyUsb: true }),
      ...(agent && { agent: { id: agent.id, name: label(agent.name, '智能体', 36) } }),
    }
    const stop = () => serialize(() => close(session))
    const calls = room({ info, askAgent, stop, ringMs, joinMs })
    const server = transport(network, { key, cert }, calls)
    const session = { info, calls, server }
    try {
      const localPort = await server.desktop()
      const port = await server.phone()
      const params = new URLSearchParams({ host: network.host, port, fp, pin: info.pin })
      info.url = (harmonyUsb ? 'aihook://usb?' : 'aihook://join?') + params
      info.desktopUrl = 'ws://127.0.0.1:' + localPort + '/nearby'
      if (harmonyUsb) session.usb = await openHarmonyUsb({ port, fp, stop, hdc, usbPort })
      else if (process.platform === 'darwin' && ((advertise && network.iface) || advertise === 'local'))
        session.ad = announce(network, port, fp)
      session.timer = setTimeout(stop, info.expiresAt - Date.now())
      active = session
      return state()
    } catch (err) {
      await Promise.all([server.close(), session.usb?.close()])
      if (err instanceof HarmonyUsbError) throw err
      throw Error('附近通话启动失败，请检查本地网络权限')
    }
  }
  return {
    start: (options) => serialize(() => open(options)),
    stop: () => serialize(() => close(active)),
    state,
  }
}

import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { on, once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { connect as tcp } from 'node:net'
import { tmpdir } from 'node:os'
import { join as pathJoin } from 'node:path'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { checkServerIdentity, connect } from 'node:tls'
import WebSocket from 'ws'
import { createApi } from './api.mjs'
import { localHdc } from './harmony-usb.mjs'
import { createNearby, nearbyOpenSSL } from './nearby.mjs'

const loopback = { address: '127.0.0.1', advertise: false }
const origin = 'http://127.0.0.1:4387'

test('nearby TLS uses system OpenSSL or an explicit absolute executable path', () => {
  for (const platform of ['darwin', 'linux']) {
    assert.equal(nearbyOpenSSL(platform), '/usr/bin/openssl')
    assert.equal(nearbyOpenSSL(platform, '/opt/bin/openssl'), '/opt/bin/openssl')
    assert.throws(() => nearbyOpenSSL(platform, './openssl'), /AIHOOK_OPENSSL/)
  }
  const windows = 'C:\\Program Files\\OpenSSL\\bin\\openssl.exe'
  assert.equal(nearbyOpenSSL('win32', windows), windows)
  for (const input of [undefined, 'openssl.exe', 'C:openssl.exe', '\\bin\\openssl.exe', '//host/bin/openssl.exe', 'C:/bin/openssl.cmd']) {
    assert.throws(() => nearbyOpenSSL('win32', input), /AIHOOK_OPENSSL/)
  }
})

async function pinnedConnection(state, expectedHost = loopback.address) {
  const params = new URL(state.url).searchParams
  const host = params.get('host'),
    port = Number(params.get('port'))
  assert.equal(host, expectedHost)
  // Bootstrap only the leaf. No credentials or application data before the pin matches.
  const socket = connect({ host: loopback.address, port, rejectUnauthorized: false })
  await once(socket, 'secureConnect')
  const cert = socket.getPeerX509Certificate()
  socket.destroy()
  assert.equal(createHash('sha256').update(cert.raw).digest('hex'), params.get('fp'))
  assert.equal(cert.ca, false)
  assert.equal(cert.checkIP(host), host)
  return { url: 'wss://' + loopback.address + ':' + port + '/nearby', ca: cert.toString() }
}

async function fixture(t, { askAgent, ...options } = {}) {
  const hub = createNearby({ askAgent }, { ...loopback, ...options })
  t.after(() => hub.stop())
  assert.deepEqual(hub.state(), { active: false })
  const state = await hub.start({ name: 'Mac', agent: askAgent && { id: 'local-model', name: '智能体' } })
  const phone = await pinnedConnection(state)

  async function open(desktop = false) {
    const socket = desktop
      ? new WebSocket(state.desktopUrl, { origin })
      : new WebSocket(phone.url, { ca: phone.ca })
    const incoming = on(socket, 'message', { close: ['close'] })
    const closed = once(socket, 'close')
    await once(socket, 'open')
    async function next(type) {
      const { value } = await incoming.next()
      assert.ok(value, 'unexpected disconnect while waiting for ' + type)
      const [data, binary] = value
      if (type === 'audio') {
        assert.ok(binary)
        return data
      }
      assert.equal(binary, false)
      const json = JSON.parse(data)
      assert.equal(json.type, type)
      return json
    }
    const send = (type, fields = {}) => socket.send(JSON.stringify({ type, ...fields }))
    return { socket, next, closed, send }
  }

  async function join(name, desktop = false) {
    const client = await open(desktop)
    client.send('join', { name, pin: desktop ? state.desktopToken : state.pin })
    const { id, peers, invite } = await client.next('welcome')
    assert.equal(invite, state.url)
    assert.equal(
      peers.some((peer) => peer.id === id),
      false,
    )
    return { ...client, id, peers }
  }
  return { hub, state, phone, join, open }
}

test(
  'private listeners issue short-lived invitations and rotate credentials on restart',
  { timeout: 5000 },
  async (t) => {
    const { hub, state, phone, join } = await fixture(t)
    assert.equal(state.advertising, false)
    assert.match(state.pin, /^\d{6}$/)
    assert.match(state.fp, /^[0-9a-f]{64}$/)
    assert.match(state.desktopToken, /^[0-9a-f]{64}$/)
    assert.ok(state.expiresAt - Date.now() <= 900_000 && state.expiresAt - Date.now() > 890_000)
    assert.equal(
      state.url,
      'aihook://join?host=127.0.0.1&port=' +
        new URL(phone.url).port +
        '&fp=' +
        state.fp +
        '&pin=' +
        state.pin,
    )
    await assert.rejects(hub.start(), /请先结束/)
    const phoneClient = await join('Phone')
    const desktop = await join('Mac', true)
    assert.equal(hub.state().clients, 1)
    await hub.stop()
    await Promise.all([phoneClient.closed, desktop.closed])
    assert.deepEqual(hub.state(), { active: false })
    await assert.rejects(once(new WebSocket(phone.url, { ca: phone.ca }), 'open'), /ECONNREFUSED/)
    const rotated = await hub.start()
    assert.notEqual(rotated.fp, state.fp)
    assert.notEqual(rotated.desktopToken, state.desktopToken)
    await Promise.all([hub.stop(), hub.stop()])
  },
)

test(
  'host, origin, listener-specific credentials and PIN throttling guard admission',
  { timeout: 5000 },
  async (t) => {
    const { hub, state, phone, join, open } = await fixture(t)
    const denied = (url, opts) => assert.rejects(once(new WebSocket(url, opts), 'open'), /403/)
    await denied(state.desktopUrl, {})
    await denied(state.desktopUrl, { origin: 'http://localhost.evil' })
    await denied(state.desktopUrl, { origin, headers: { Host: 'evil' } })
    await denied(phone.url, { ca: phone.ca, origin })
    await denied(phone.url, { ca: phone.ca, headers: { Host: 'evil' } })
    const desktop = await open(true)
    desktop.send('join', { name: 'spoof', pin: state.pin })
    await desktop.next('error')
    assert.equal((await desktop.closed)[0], 1008)
    for (let i = 0; i < 6; i++) {
      const phoneClient = await open()
      if (!i) phoneClient.socket.send(Buffer.alloc(640))
      else phoneClient.send('join', { name: 'spoof', pin: i === 5 ? state.pin : state.desktopToken })
      const { message } = await phoneClient.next('error')
      assert.match(message, i === 5 ? /尝试次数过多/ : /配对码错误/)
      assert.equal((await phoneClient.closed)[0], 1008)
    }
    assert.equal(hub.state().clients, 0)
    await join('Mac', true)
  },
)

test('only an answered device call carries bounded, bidirectional PCM', { timeout: 5000 }, async (t) => {
  const { hub, join } = await fixture(t)
  const a = await join('Mac', true)
  const b = await join('Android')
  assert.deepEqual(b.peers, [{ id: a.id, name: 'Mac', kind: 'device' }])
  assert.deepEqual((await a.next('peers')).peers, [{ id: b.id, name: 'Android', kind: 'device' }])
  const c = await join('iPhone')
  await Promise.all([a.next('peers'), b.next('peers')])
  assert.equal(hub.state().clients, 2)
  b.socket.send(Buffer.alloc(640))
  await b.next('error')
  a.send('call', { to: b.id })
  assert.equal((await a.next('ringing')).peer.id, b.id)
  assert.equal((await b.next('incoming')).peer.id, a.id)
  a.send('accept')
  await a.next('error')
  c.send('call', { to: a.id })
  await c.next('error')
  a.socket.send(Buffer.alloc(1280))
  await a.next('error')
  b.send('accept')
  assert.equal((await a.next('connected')).peer.id, b.id)
  assert.equal((await b.next('connected')).peer.id, a.id)
  b.send('ask', { text: 'test' })
  await b.next('error')
  for (const length of [638, 641, 2562]) {
    b.socket.send(Buffer.alloc(length))
    await b.next('error')
  }
  const voiceA = Buffer.alloc(640, 11),
    voiceB = Buffer.alloc(2560, 42)
  a.socket.send(voiceA)
  b.socket.send(voiceB)
  assert.deepEqual(await b.next('audio'), voiceA)
  assert.deepEqual(await a.next('audio'), voiceB)
  b.send('hangup')
  await Promise.all([a.next('ended'), b.next('ended')])
  a.socket.send(voiceA)
  a.send('ask', { text: 'late' })
  assert.match((await a.next('error')).message, /智能体/)
  await delay(240)
  a.socket.send(voiceA)
  assert.match((await a.next('error')).message, /语音/)
  b.send('ask', { text: 'late' })
  assert.match((await b.next('error')).message, /智能体/)
  a.socket.close()
  assert.equal((await c.next('peers')).peers.length, 1)
})

test('reject, unanswered, disconnect and reconnect release call state', { timeout: 5000 }, async (t) => {
  const { join } = await fixture(t, { ringMs: 200 })
  const a = await join('Mac', true)
  const b = await join('Mac', true)
  assert.equal((await a.next('peers')).peers[0].name, 'Mac (2)')
  async function ring() {
    b.send('call', { to: a.id })
    await Promise.all([a.next('incoming'), b.next('ringing')])
  }
  await ring()
  a.send('reject')
  await Promise.all([a.next('ended'), b.next('ended')])
  await ring()
  assert.match((await b.next('ended')).reason, /无人接听/)
  await a.next('ended')
  await ring()
  a.socket.close()
  assert.match((await b.next('ended')).reason, /离线/)
  assert.deepEqual((await b.next('peers')).peers, [])
  const c = await join('Mac', true)
  assert.equal((await b.next('peers')).peers[0].id, c.id)
})

test(
  'agent calls are opt-in, scoped to one model, text only and cancelled on hangup',
  { timeout: 5000 },
  async (t) => {
    const requests = []
    const { join } = await fixture(t, {
      askAgent: async (req) => {
        requests.push(req)
        if (req.text === 'wait') await once(req.signal, 'abort')
        if (req.text === 'fail') throw Error('private provider details')
        return '答 ' + req.text
      },
    })
    const a = await join('iPhone')
    const [agent] = a.peers
    assert.equal(agent.kind, 'agent')
    assert.notEqual(agent.id, 'local-model')
    const ask = (text) => a.send('ask', { id: 'another-model', text })
    ask('too early')
    await a.next('error')
    a.send('call', { to: agent.id })
    await a.next('ringing')
    await a.next('connected')
    a.socket.send(Buffer.alloc(640))
    await a.next('error')
    ask('x'.repeat(1201))
    await a.next('error')
    assert.equal(requests.length, 0)
    ask('  你好 ')
    assert.equal((await a.next('answer')).text, '答 你好')
    assert.equal(requests[0].id, 'local-model')
    ask('fail')
    assert.doesNotMatch((await a.next('error')).message, /private/)
    ask('wait')
    ask('duplicate')
    assert.match((await a.next('error')).message, /等待/)
    a.send('hangup')
    await a.next('ended')
    assert.equal(requests.length, 3)
    assert.equal(requests[2].signal.aborted, true)
    ask('too late')
    await a.next('error')
  },
)

test('expiry closes listeners and aborts in-flight work', { timeout: 5000 }, async (t) => {
  let signal
  const { hub, join } = await fixture(t, {
    lifetimeMs: 500,
    async askAgent(req) {
      signal = req.signal
      await once(signal, 'abort')
      return 'late'
    },
  })
  const a = await join('iPhone')
  a.send('call', { to: a.peers[0].id })
  await a.next('ringing')
  await a.next('connected')
  a.send('ask', { text: 'waiting' })
  await a.closed
  assert.equal(signal.aborted, true)
  assert.deepEqual(hub.state(), { active: false })
})

test('unjoined, oversized and over-capacity connections are dropped', { timeout: 5000 }, async (t) => {
  const { hub, open, join, state } = await fixture(t, { joinMs: 250 })
  const pending = await open()
  await pending.closed
  assert.equal(hub.state().clients, 0)
  const large = await open()
  large.socket.send(Buffer.alloc(8193))
  await large.closed
  assert.equal(hub.state().clients, 0)
  const first = await join('A'.repeat(100))
  for (let i = 1; i < 10; i++) {
    const user = await join('A'.repeat(100))
    const names = user.peers.map((peer) => peer.name)
    assert.ok(names.every((name) => name.length <= 24))
    assert.equal(new Set(names).size, i)
  }
  const extra = await open()
  extra.send('join', { pin: state.pin, name: '11' })
  assert.match((await extra.next('error')).message, /人数已满/)
  assert.equal((await extra.closed)[0], 1008)
  assert.equal(hub.state().clients, 10)
  await hub.stop()
  await first.closed
})

test(
  'a synthetic provider quota exception closes access instead of retrying',
  { timeout: 5000 },
  async (t) => {
    let count = 0
    const { hub, join } = await fixture(t, {
      async askAgent() {
        count++
        throw Object.assign(Error('test fixture'), { code: 402 })
      },
    })
    const guest = await join('Phone')
    guest.send('call', { to: guest.peers[0].id })
    await guest.next('ringing')
    await guest.next('connected')
    guest.send('ask', { text: 'test fixture' })
    await guest.closed
    assert.equal(count, 1)
    assert.deepEqual(hub.state(), { active: false })
  },
)

test('Android emulator alias is limited to a loopback test hub', { timeout: 5000 }, async (t) => {
  await assert.rejects(createNearby({}, { emulator: true }).start(), /回环/)
  const hub = createNearby({}, { ...loopback, emulator: true })
  t.after(() => hub.stop())
  const state = await hub.start()
  const host = '10.0.2.2'
  const { url, ca } = await pinnedConnection(state, host)
  const ws = new WebSocket(url, {
    ca,
    headers: { Host: host + ':' + new URL(url).port },
    checkServerIdentity: (_, cert) => checkServerIdentity(host, cert),
  })
  await once(ws, 'open')
  ws.send(JSON.stringify({ type: 'join', pin: state.pin, name: 'Emulator' }))
  const [data] = await once(ws, 'message')
  assert.equal(JSON.parse(data).type, 'welcome')
  assert.equal(hub.state().clients, 1)
})

if (process.platform === 'darwin' && process.env.AIHOOK_TEST_BONJOUR === 'local') {
  test(
    'Bonjour registers, resolves and withdraws the service only on the Mac',
    { timeout: 8000 },
    async (t) => {
      const hub = createNearby({}, { ...loopback, advertise: 'local' })
      t.after(() => hub.stop())
      const state = await hub.start()
      const service = 'AIHook-' + state.fp.slice(-8).toUpperCase()
      const port = new URL(state.url).searchParams.get('port')
      const type = '_aihook._tcp.'
      const lookup = (...args) =>
        spawn('/usr/bin/dns-sd', ['-lo', ...args, type, 'local.'], { env: {}, timeout: 5000 })
      const browse = lookup('-B')
      t.after(() => browse.kill())
      let seen = false,
        removed = false
      for await (const chunk of browse.stdout) {
        const lines = chunk
          .toString()
          .split('\n')
          .filter((line) => line.includes(service))
        if (!seen && lines.some((line) => /\bAdd\b/.test(line))) {
          seen = true
          const resolve = lookup('-L', service)
          t.after(() => resolve.kill())
          let output = ''
          for await (const reply of resolve.stdout) {
            output += reply
            if (output.includes('fp=' + state.fp) && output.includes('addr=' + loopback.address)) break
          }
          assert.ok(
            output.includes(':' + port) &&
              output.includes('fp=' + state.fp) &&
              output.includes('addr=' + loopback.address),
          )
          assert.ok(!output.includes('pin=') && !output.includes(state.desktopToken))
          await hub.stop()
        }
        if (seen && lines.some((line) => /\bRmv\b/.test(line))) {
          removed = true
          break
        }
      }
      assert.ok(seen && removed)
    },
  )
}

const serial = 'mock-private-device'
const connected = serial + '\tUSB\tConnected\tlocalhost\thdc'
const usbRequest = { name: 'Mac', harmonyUsb: true }

function simulatedUsb(options = {}) {
  const rules = new Set()
  const created = [],
    removed = [],
    commands = []
  async function hdc(args) {
    commands.push(args)
    if (args.join(' ') === 'list targets -v') return options.targets ?? connected
    if (args[0] !== '-t' || args[1] !== serial) throw Error('wrong selector')
    const command = args.slice(2).join(' ')
    if (command === 'shell param get const.product.brand') return options.brand ?? 'HUAWEI\r\n'
    if (command === 'fport ls') {
      if (options.conflict && !rules.size) return serial + ' tcp:' + options.conflict + ' tcp:1 [Reverse]'
      return [...rules].join('\n') || '[Empty]'
    }
    if (args[2] === 'rport' && args[3] === args[4]) {
      if (options.failSecond && created.length) return '[Fail] ' + serial
      if (options.crash && created.length) throw Error('simulated HDC command with ' + serial)
      rules.add(serial + ' ' + args[3] + ' ' + args[4] + ' [Reverse]')
      created.push(Number(args[3].slice(4)))
      return 'Forwardport result:OK\n'
    }
    if (command.startsWith('fport rm ') && args[4] === args[5]) {
      if (options.removeFailure) throw Error(serial)
      if (!rules.delete(serial + ' ' + args[4] + ' ' + args[5] + ' [Reverse]'))
        throw Error('incorrect removal')
      removed.push(Number(args[4].slice(4)))
      return 'Remove forward ruler success, ruler:' + args[4] + ' ' + args[5]
    }
    throw Error('unexpected operation')
  }
  return { options: { ...loopback, hdc, usbPort: 0 }, commands, created, removed, rules }
}

async function metadata(port) {
  const socket = tcp({ host: loopback.address, port })
  let text = ''
  for await (const chunk of socket) text += chunk
  return text
}

test(
  'USB API uses loopback, pinned WSS and a one-line discovery record without PIN',
  { timeout: 5000 },
  async (t) => {
    const mock = simulatedUsb()
    const directory = await mkdtemp(pathJoin(tmpdir(), 'aihook-usb-test-'))
    const api = createApi({ directory, nearbyOptions: mock.options })
    const server = createServer(api.handle)
    t.after(async () => {
      await api.close()
      await new Promise((resolve) => server.close(resolve))
      await rm(directory, { recursive: true, force: true })
    })
    server.listen(0, loopback.address)
    await once(server, 'listening')
    const post = async (action, body = {}) => {
      const result = await fetch('http://127.0.0.1:' + server.address().port + '/api/nearby/' + action, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-AIHook': '1' },
        body: JSON.stringify(body),
      })
      assert.ok(result.ok)
      return result.json()
    }
    const state = await post('start', usbRequest)
    assert.equal(state.harmonyUsb, true)
    assert.equal(state.advertising, false)
    assert.equal(JSON.stringify(state).includes(serial), false)
    const [port, info] = mock.created
    assert.notEqual(info, 4399)
    assert.equal(
      state.url,
      'aihook://usb?host=127.0.0.1&port=' + port + '&fp=' + state.fp + '&pin=' + state.pin,
    )
    assert.equal(await metadata(info), 'AIHOOK/1 ' + port + ' ' + state.fp + '\n')
    const { url, ca } = await pinnedConnection(state)
    const socket = new WebSocket(url, { ca })
    await once(socket, 'open')
    socket.send(JSON.stringify({ type: 'join', name: 'Harmony', pin: state.pin }))
    const [welcome] = await once(socket, 'message')
    assert.equal(JSON.parse(welcome).invite, state.url)
    const closed = once(socket, 'close')
    assert.deepEqual(await post('stop'), { active: false })
    await closed
    assert.deepEqual(mock.removed, [info, port])
    assert.equal(mock.rules.size, 0)
    await assert.rejects(metadata(info), /ECONNREFUSED/)
  },
)

test('USB rejects ambiguous, unauthorized, non-USB and non-Huawei targets without forwarding', async (t) => {
  for (const options of [
    { targets: '[Empty]' },
    { targets: connected.replace('USB', 'TCP') },
    { targets: connected.replace('Connected', 'Unauthorized') },
    { targets: connected + '\nother USB Connected test hdc' },
    { targets: '-option USB Connected test hdc' },
    { brand: 'different' },
  ]) {
    const mock = simulatedUsb(options)
    const hub = createNearby({}, mock.options)
    t.after(() => hub.stop())
    await assert.rejects(
      hub.start(usbRequest),
      (error) => error.message.includes('华为') && !error.message.includes(serial),
    )
    assert.deepEqual(hub.state(), { active: false })
    assert.ok(!mock.commands.some((args) => args.includes('rport') || args.includes('fport')))
  }
})

test('USB unwinds partial setup and redacts command output and thrown diagnostics', async (t) => {
  for (const options of [{ failSecond: true }, { crash: true }]) {
    const mock = simulatedUsb(options)
    const hub = createNearby({}, mock.options)
    t.after(() => hub.stop())
    await assert.rejects(hub.start(usbRequest), (err) => !err.message.includes(serial))
    assert.deepEqual(hub.state(), { active: false })
    assert.equal(mock.created.length, 1)
    assert.deepEqual(mock.removed, mock.created)
    assert.equal(mock.rules.size, 0)
    await assert.rejects(metadata(mock.created[0]), /ECONNREFUSED/)
  }
})

test('USB preserves pre-existing rules and rules replaced during a session', async (t) => {
  const ephemeral = createServer()
  ephemeral.listen(0, loopback.address)
  await once(ephemeral, 'listening')
  const conflict = ephemeral.address().port
  const occupied = simulatedUsb({ conflict })
  const bus = createNearby({}, { ...occupied.options, usbPort: conflict })
  t.after(() => bus.stop())
  await assert.rejects(bus.start(usbRequest), /占用/)
  await new Promise((resolve) => ephemeral.close(resolve))
  await assert.rejects(bus.start(usbRequest), /未修改/)
  assert.deepEqual(occupied.created, [])
  assert.deepEqual(occupied.removed, [])
  const mock = simulatedUsb()
  const hub = createNearby({}, mock.options)
  t.after(() => hub.stop())
  await hub.start(usbRequest)
  const [ws, info] = mock.created
  const replacements = [
    'other tcp:' + ws + ' tcp:' + ws + ' [Reverse]',
    serial + ' tcp:' + info + ' tcp:' + info + ' [Forward]',
  ]
  mock.rules.clear()
  for (const rule of replacements) mock.rules.add(rule)
  await hub.stop()
  assert.deepEqual(mock.removed, [])
  assert.deepEqual([...mock.rules], replacements)
})

test(
  'USB expiry removes only the two confirmed mappings and releases discovery',
  { timeout: 5000 },
  async (t) => {
    const mock = simulatedUsb()
    const unrelated = serial + ' tcp:10 tcp:11 [Reverse]'
    mock.rules.add(unrelated)
    const hub = createNearby({}, { ...mock.options, lifetimeMs: 160 })
    t.after(() => hub.stop())
    await hub.start(usbRequest)
    await delay(300)
    assert.deepEqual(hub.state(), { active: false })
    assert.deepEqual([...mock.rules], [unrelated])
    assert.equal(mock.removed.length, 2)
    await assert.rejects(metadata(mock.created[1]), /ECONNREFUSED/)
  },
)

test('USB reports a failed revoke without exposing the selector or keeping listeners open', async (t) => {
  const mock = simulatedUsb({ removeFailure: true })
  const hub = createNearby({}, mock.options)
  t.after(() => hub.stop())
  await hub.start(usbRequest)
  await assert.rejects(hub.stop(), (err) => err.message.includes('撤销') && !err.message.includes(serial))
  assert.deepEqual(hub.state(), { active: false })
  for (const port of mock.created) await assert.rejects(metadata(port), /ECONNREFUSED/)
})

test('HDC resolves platform-specific SDK paths and limits the child environment', async () => {
  for (const [platform, env, file] of [
    [
      'darwin',
      { HOME: '/Users/test me' },
      '/Users/test me/Applications/DevEco-Studio.app/Contents/sdk/default/openharmony/toolchains/hdc',
    ],
    [
      'win32',
      { ProgramFiles: 'C:\\Program Files', USERPROFILE: 'C:\\Users\\test' },
      'C:\\Program Files\\Huawei\\DevEco Studio\\sdk\\default\\openharmony\\toolchains\\hdc.exe',
    ],
    ['win32', { Path: 'C:\\other;D:\\user tools' }, 'D:\\user tools\\hdc.exe'],
    ['darwin', { DEVECO_SDK_HOME: '/custom SDK' }, '/custom SDK/default/openharmony/toolchains/hdc'],
  ]) {
    const run = localHdc({
      platform,
      env: { ...env, HDC_SERVER_ADDRESS: 'test', PROVIDER_SECRET: 'test' },
      exists: (p) => p === file,
      execute: async (actual, args, options) => {
        assert.equal(actual, file)
        assert.deepEqual(args, ['list', 'targets', '-v'])
        assert.equal(options.timeout, 30_000)
        assert.equal(options.env.HDC_SERVER_ADDRESS, undefined)
        assert.equal(options.env.PROVIDER_SECRET, undefined)
        assert.equal(options.env.HOME, env.HOME)
        assert.equal(options.env.USERPROFILE, env.USERPROFILE)
        return { stdout: '[Empty]' }
      },
    })
    assert.equal(await run(['list', 'targets', '-v']), '[Empty]')
  }
})

test('HDC retries a transient read once and redacts persistent failures', async (t) => {
  for (const persistent of [false, true]) {
    const mock = simulatedUsb()
    let attempts = 0
    const hub = createNearby(
      {},
      {
        ...mock.options,
        async hdc(args) {
          if (args[0] === 'list') {
            attempts++
            if (persistent) return '[Fail]Connect server failed ' + serial
            if (attempts === 1) throw Object.assign(Error(serial), { stderr: 'Connect server failed' })
          }
          return mock.options.hdc(args)
        },
      },
    )
    t.after(() => hub.stop())
    if (persistent) {
      await assert.rejects(
        hub.start(usbRequest),
        (err) => err.message.includes('HDC') && !err.message.includes(serial),
      )
      assert.deepEqual(mock.created, [])
    } else {
      assert.equal((await hub.start(usbRequest)).harmonyUsb, true)
      await hub.stop()
      assert.equal(mock.rules.size, 0)
    }
    assert.equal(attempts, 2)
  }
})

test('HDC never repeats an uncertain write until it confirms the endpoint is still free', async (t) => {
  for (const acknowledgedElsewhere of [false, true]) {
    const mock = simulatedUsb()
    const operations = []
    const hub = createNearby(
      {},
      {
        ...mock.options,
        async hdc(args) {
          if (args[2] === 'rport' || args[2] === 'fport') {
            operations.push(args[2])
            if (args[2] === 'rport' && operations.filter((op) => op === 'rport').length === 1) {
              if (acknowledgedElsewhere) await mock.options.hdc(args)
              return '[Fail]Connect server failed'
            }
          }
          return mock.options.hdc(args)
        },
      },
    )
    t.after(() => hub.stop())
    if (acknowledgedElsewhere) {
      await assert.rejects(hub.start(usbRequest), /未能确认/)
      assert.deepEqual(operations, ['fport', 'rport', 'fport'])
      assert.deepEqual(mock.removed, [])
    } else {
      await hub.start(usbRequest)
      assert.deepEqual(operations, ['fport', 'rport', 'fport', 'rport', 'rport'])
      await hub.stop()
      assert.equal(mock.rules.size, 0)
    }
  }
})

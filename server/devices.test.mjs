import test from 'node:test'
import assert from 'node:assert/strict'
import { createDevices } from './devices.mjs'

const sample = {
  title: '设计一款 AI 旅行助手',
  stage: 'debate',
  status: 'running',
  progress: 46,
  events: [{ agent: 'Gemini', text: '核对行程节奏' }],
}

function fixture(t, { getSnapshot = () => sample, onFeedback, run = async () => '' } = {}) {
  // Even the LAN tests bind exclusively to loopback. Never invoke real device tooling.
  const devices = createDevices({ getSnapshot, onFeedback }, { run, getAddress: () => '127.0.0.1' })
  t.after(() => devices.stop())
  return devices
}

async function share(devices) {
  const state = await devices.start({ transport: 'lan' })
  const { origin, hash } = new URL(state.url)
  const headers = { Authorization: 'Bearer ' + hash.slice(1), 'X-Client': 'abcdef0123456789' }
  return { state, origin, headers }
}

test('companion shell is public, task and feedback require bearer, admin routes absent', async (t) => {
  const devices = fixture(t)
  assert.deepEqual(devices.state(), { active: false })
  const { state, origin, headers } = await share(devices)
  assert.ok(state.expiresAt - Date.now() <= 900_000 && state.expiresAt > Date.now() + 890_000)
  assert.equal(state.clients, 0)
  const page = await fetch(origin)
  assert.equal(page.status, 200)
  assert.equal(page.headers.get('cache-control'), 'no-store')
  assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/)
  const html = await page.text()
  assert.match(html, /AIHook/)
  assert.ok(!html.includes(sample.title))
  assert.ok(!html.includes(new URL(state.url).hash.slice(1)))
  assert.equal((await fetch(origin + '/snapshot')).status, 401)
  assert.equal(
    (await fetch(origin + '/snapshot', { headers: { Authorization: 'Bearer invalid' } })).status,
    401,
  )
  assert.equal(
    (await fetch(origin + '/snapshot', { headers: { ...headers, Origin: 'https://example.com' } })).status,
    403,
  )
  assert.equal((await fetch(origin + '/feedback', { method: 'POST' })).status, 401)
  for (const path of ['/api/settings', '/api/tasks', '/feedback', '/snapshot?token=guess']) {
    assert.equal((await fetch(origin + path, { headers })).status, 404)
  }
  assert.equal(devices.state().clients, 0)
  const response = await fetch(origin + '/snapshot', { headers })
  const { remaining, canComment, ...status } = await response.json()
  assert.ok(remaining > 0)
  assert.equal(canComment, false)
  assert.deepEqual(status, sample)
  assert.equal(devices.state().clients, 1)
  await fetch(origin + '/snapshot', { headers })
  assert.equal(devices.state().clients, 1)
  await fetch(origin + '/snapshot', { headers: { ...headers, 'X-Client': '0000000000000000' } })
  assert.equal(devices.state().clients, 2)
})

test('bounded, redacted status does not serialize arbitrary task and event fields', async (t) => {
  const devices = fixture(t, {
    getSnapshot: () => ({
      ...sample,
      progress: 123,
      prompt: 'secret value',
      apiKey: 'secret value',
      title: '报告 token=hidden https://example.com/hidden?key=hidden',
      events: [
        { agent: 'first', text: 'cutoff' },
        { agent: 'a', text: 'Bearer hidden', token: 'secret value' },
        { agent: 'b', text: 'sk-test-key 模型' },
        { agent: 'c', text: '密码：hidden' },
        { agent: 'd', text: 'x'.repeat(200) },
      ],
    }),
  })
  const { origin, headers } = await share(devices)
  const data = await (await fetch(origin + '/snapshot', { headers })).json()
  assert.equal(data.progress, 100)
  assert.equal(data.events.length, 4)
  assert.equal(data.events.at(-1).text.length, 100)
  assert.doesNotMatch(JSON.stringify(data), /hidden|secret value|cutoff|sk-test-key|example\.com/)
})

test('feedback is short, rate-limited plain text, with no execution of extra fields', async (t) => {
  const notes = []
  const devices = fixture(t, { onFeedback: (note) => notes.push(note) })
  const { origin, headers } = await share(devices)
  async function post(body, type = 'application/json') {
    const res = await fetch(origin + '/feedback', {
      method: 'POST',
      headers: { ...headers, 'Content-Type': type, Origin: origin },
      body,
    })
    return res.status
  }
  assert.equal(await post('{}', 'text/plain'), 415)
  assert.equal(await post('x'.repeat(2100)), 413)
  for (const body of ['{', '{}', 'null', '{"text":"  "}', JSON.stringify({ text: 'x'.repeat(281) })]) {
    assert.equal(await post(body), 400)
  }
  assert.equal(await post(JSON.stringify({ text: '  核对航班时间 ✈️  ', operation: 'run' })), 204)
  assert.equal(await post('{"text":"again"}'), 429)
  assert.deepEqual(notes, ['核对航班时间 ✈️'])
})

test('replacing a session invalidates its QR and stop closes the listener', async (t) => {
  const devices = fixture(t)
  const old = await share(devices)
  const current = await share(devices)
  assert.notEqual(old.headers.Authorization, current.headers.Authorization)
  assert.equal((await fetch(current.origin + '/snapshot', { headers: old.headers })).status, 401)
  await devices.stop()
  await devices.stop()
  assert.deepEqual(devices.state(), { active: false })
  await assert.rejects(fetch(current.origin + '/snapshot', { headers: current.headers }))
})

test('expiration invalidates state and removes listener without an admin poll', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() })
  const devices = fixture(t)
  await share(devices)
  assert.equal(devices.state().active, true)
  t.mock.timers.tick(15 * 60_000)
  await Promise.resolve()
  assert.deepEqual(devices.state(), { active: false })
})

const usb = `List of devices attached
ABC123 device usb:12-3 product:sdk model:Pixel_8_Pro device:husky transport_id:12
emulator-5554 device product:emulator transport_id:13
192.168.0.14:5555 device transport_id:14
adb-random._adb-tls-connect._tcp device transport_id:15
ABC456 unauthorized usb:12-4 transport_id:16
`

test('scan returns only opaque IDs and USB opens a scoped Android reverse port', async (t) => {
  const commands = []
  let target
  const run = async (command, args) => {
    commands.push([command, ...args])
    if (command === 'idevice_id') return '00008030-0123456790ABCDEF\n'
    if (args[0] === 'devices') return usb
    if (args.includes('--list')) return 'UsbFfs tcp:8081 tcp:8081\nUsbFfs ' + target + ' ' + target + '\n'
    target = args.at(-1)
    return ''
  }
  const devices = fixture(t, { run })
  const list = await devices.scan()
  assert.doesNotMatch(JSON.stringify(list), /ABC123|ABC456|0123456790ABCDEF|transport_id|selector/)
  assert.deepEqual(
    list.map(({ kind, name, status }) => [kind, name, status]),
    [
      ['android', 'Pixel 8 Pro', 'device'],
      ['android', 'Android', 'unauthorized'],
      ['ios', 'iPhone / iPad', 'detected'],
    ],
  )
  assert.deepEqual(commands, [
    ['adb', 'devices', '-l'],
    ['idevice_id', '--list'],
  ])
  for (const serial of ['ABC123', '--remove-all', list[1].id, list[2].id]) {
    await assert.rejects(devices.start({ transport: 'usb', serial }), /USB/)
  }
  assert.ok(commands.every((cmd) => !cmd.includes('reverse')))
  const state = await devices.start({ transport: 'usb', serial: list[0].id })
  const url = new URL(state.url)
  assert.equal(url.hostname, '127.0.0.1')
  assert.equal(target, 'tcp:' + url.port)
  assert.deepEqual(commands.at(-1), ['adb', '-t', '12', 'reverse', '--no-rebind', target, target])
  assert.equal((await fetch(state.url)).status, 200)
  await devices.stop()
  assert.deepEqual(commands.slice(-2), [
    ['adb', '-t', '12', 'reverse', '--list'],
    ['adb', '-t', '12', 'reverse', '--remove', target],
  ])
})

test('USB failures do not expose command output or remove other reverse mappings', async (t) => {
  let fail = true
  const commands = []
  const run = async (command, args) => {
    commands.push([command, ...args])
    if (command !== 'adb') return ''
    if (args[0] === 'devices') return usb
    if (fail) throw new Error('ABC123 diagnostic')
    if (args.includes('--list')) return 'UsbFfs tcp:8081 tcp:8082'
    return ''
  }
  const devices = fixture(t, { run })
  const serial = (await devices.scan())[0].id
  await assert.rejects(
    devices.start({ transport: 'usb', serial }),
    (err) => /USB/.test(err.message) && !/ABC123/.test(err.message),
  )
  assert.equal(devices.state().active, false)
  fail = false
  await devices.start({ transport: 'usb', serial })
  await devices.stop()
  assert.ok(commands.every((cmd) => !cmd.includes('--remove')))
})

test('missing private interface or unsupported connection kind cannot start a listener', async (t) => {
  const devices = createDevices({ getSnapshot: () => sample }, { getAddress: () => undefined })
  t.after(() => devices.stop())
  await assert.rejects(devices.start({ transport: 'lan' }), /IPv4/)
  await assert.rejects(devices.start({ transport: 'other' }), /USB/)
  assert.equal(devices.state().active, false)
})

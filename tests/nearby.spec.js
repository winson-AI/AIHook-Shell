import { test, expect } from '@playwright/test'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createApi } from '../server/api.mjs'
import { createDiscovery } from '../server/local.mjs'

test.use({
  launchOptions: {
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--mute-audio'],
  },
})

const click = (page, name) => page.getByRole('button', { name, exact: true }).click()
const dialog = (page) => page.getByRole('dialog').last()
const tracks = (page) =>
  page.evaluate(() => window.inputs.map((t) => (t.readyState === 'live' ? t.enabled : 'ended')))
const received = (page) => page.evaluate(() => window.framesReceived)

async function setup(context, run, hdc) {
  const directory = await mkdtemp(join(tmpdir(), 'aihook-nearby-'))
  const model = 'fixture:local'
  const questions = []
  const discovery = createDiscovery({
    inspect: async (id) => ({ id }),
    desktop: async () => [],
    request: async (resource, signal, data) => {
      if (resource === 'tags') return { models: [{ name: model, digest: 'test', size: 1e9 }] }
      questions.push(data.messages)
      return { done: true, message: { content: '已收到问题。' } }
    },
  })
  const api = createApi({
    directory,
    discovery,
    nearbyOptions: { address: '127.0.0.1', advertise: false, hdc },
  })
  const server = createServer(api.handle)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const root = 'http://127.0.0.1:' + server.address().port
  const request = async (path, body) =>
    fetch(root + '/api/' + path, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', 'X-AIHook': '1' },
      body: JSON.stringify(body),
    })
  try {
    await context.route('**/api/**', async (route) => {
      const req = route.request(),
        url = new URL(req.url())
      const result = await request(
        url.pathname.slice(5) + url.search,
        req.postData() ? req.postDataJSON() : undefined,
      )
      await route.fulfill({ status: result.status, json: await result.json() })
    })
    await context.addInitScript(() => {
      window.inputs = []
      window.framesReceived = 0
      const devices = navigator.mediaDevices
      const media = devices.getUserMedia.bind(devices)
      devices.getUserMedia = async (config) => {
        const stream = await media(config)
        window.inputs.push(...stream.getAudioTracks())
        return stream
      }
      const start = AudioBufferSourceNode.prototype.start
      AudioBufferSourceNode.prototype.start = function (...args) {
        if (this.buffer?.sampleRate === 16000 && this.buffer.length === 320) window.framesReceived++
        return start.apply(this, args)
      }
    })
    await run({ request, questions, model })
  } finally {
    await api.close()
    await new Promise((resolve) => server.close(resolve))
    await rm(directory, { recursive: true, force: true })
  }
}

test('Nearby pairs two workspaces, gates both microphones and relays live audio until hangup', async ({
  page,
  context,
}) => {
  await setup(context, async ({ request }) => {
    const other = await context.newPage()
    await page.goto('/')
    await click(page, '设备')
    await page.locator('.nearby-entry').click()
    await expect(dialog(page)).toContainText('发现附近的伙伴')
    await click(page, '开启附近发现')
    await expect(dialog(page)).toContainText('等待手机加入')
    await other.goto('/')
    await expect(page.locator('.near-panel .entry')).toHaveCount(1)
    await page.locator('.near-panel .entry button').click()
    await expect(dialog(other)).toContainText('邀请你语音通话')
    expect(await tracks(page)).toEqual([])
    expect(await tracks(other)).toEqual([])
    await click(other, '拒绝')
    await expect(dialog(page)).toContainText('已拒绝来电')
    expect(await tracks(other)).toEqual([])
    await page.locator('.near-panel .entry button').click()
    await click(other, '接听')
    for (const tab of [page, other]) {
      await expect(dialog(tab)).toContainText('语音通话中')
      await expect.poll(() => received(tab)).toBeGreaterThan(3)
      expect(await tracks(tab)).toEqual([true])
    }
    await click(page, '静音')
    expect(await tracks(page)).toEqual([false])
    await click(page, '取消静音')
    expect(await tracks(page)).toEqual([true])
    await click(other, '挂断')
    await expect(dialog(page)).toContainText('通话已结束')
    for (const tab of [page, other]) await expect.poll(() => tracks(tab)).toEqual(['ended'])
    await click(page, '关闭附近发现')
    await expect(dialog(page)).toContainText('开启附近发现')
    expect((await (await request('state')).json()).nearby).toEqual({ active: false })
  })
})

test('Nearby exposes only the selected local model, permits one-shot Q&A without microphone', async ({
  page,
  context,
}) => {
  await setup(context, async ({ request, questions, model }) => {
    const cli = await (await request('endpoints', { name: 'Codex', kind: 'cli', model: 'codex' })).json()
    expect((await request('nearby/start', { name: 'Mac', agentId: cli.id })).status).toBe(400)
    await request('local/scan', {})
    const local = await (await request('endpoints', { name: '测试助手', kind: 'ollama', model })).json()
    await page.setViewportSize({ width: 375, height: 812 })
    await page.goto('/')
    await click(page, '附近通话')
    await expect(page.locator('.near-panel option')).toHaveCount(2)
    await page.getByLabel('允许配对设备呼叫').selectOption(local.id)
    await click(page, '开启附近发现')
    await expect(page.getByRole('button', { name: '呼叫 测试助手' })).toBeVisible()
    expect((await request('endpoints/remove', { id: local.id })).status).toBe(400)
    expect(await dialog(page).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBeTruthy()
    await click(page, '呼叫 测试助手')
    await page.getByLabel('向智能体提问').fill('你好')
    await click(page, '提问')
    await expect(dialog(page)).toContainText('已收到问题。')
    expect(questions.length).toBe(1)
    expect(questions[0].map((m) => m.role)).toEqual(['system', 'user'])
    expect(questions[0][1].content).toBe('你好')
    expect(await tracks(page)).toEqual([])
    await click(page, '挂断')
    await click(page, '关闭附近发现')
    await expect(dialog(page)).toContainText('开启附近发现')
    expect((await request('endpoints/remove', { id: local.id })).ok).toBe(true)
  })
})

test('A microphone grant arriving after hangup is released immediately', async ({ page, context }) => {
  await setup(context, async () => {
    const other = await context.newPage()
    await page.goto('/')
    await click(page, '附近通话')
    await click(page, '开启附近发现')
    await expect(dialog(page)).toContainText('等待手机加入')
    await other.goto('/')
    await page.evaluate(() => {
      const media = navigator.mediaDevices.getUserMedia
      navigator.mediaDevices.getUserMedia = (config) =>
        new Promise((resolve) => {
          window.grantLate = () => resolve(media(config))
        })
    })
    await page.locator('.near-panel .entry button').click()
    await click(other, '接听')
    await page.waitForFunction(() => typeof window.grantLate === 'function')
    await click(other, '挂断')
    await expect(dialog(page)).toContainText('通话已结束')
    await page.evaluate(() => window.grantLate())
    await expect.poll(() => tracks(page)).toEqual(['ended'])
    expect(await received(other)).toBe(0)
    await click(page, '关闭附近发现')
    await expect(dialog(page)).toContainText('开启附近发现')
  })
})

test('Harmony USB opens a private room and releases exactly the forwarded ports', async ({
  page,
  context,
}) => {
  const rules = new Set()
  const hdc = async (args) => {
    if (args[0] === 'list') return 'phone USB Connected localhost hdc'
    const [, id, command, a, b] = args
    expect(id).toBe('phone')
    if (command === 'shell') return 'HUAWEI'
    if (command === 'fport' && a === 'ls')
      return Array.from(rules, (port) => 'phone ' + port + ' ' + port + ' [Reverse]').join('\n') || '[Empty]'
    if (command === 'rport') {
      rules.add(a)
      return 'Forwardport result:OK'
    }
    if (a === 'rm') {
      rules.delete(b)
      return 'Remove forward ruler success'
    }
    throw new Error('Unexpected command')
  }
  await setup(
    context,
    async ({ request }) => {
      await page.setViewportSize({ width: 375, height: 812 })
      await page.goto('/')
      await click(page, '附近通话')
      await click(page, '鸿蒙 USB')
      await expect(dialog(page)).toContainText('授权本机 USB 调试')
      await click(page, '开启 USB 发现')
      await expect(dialog(page)).toContainText('查找 USB 主机')
      await expect(dialog(page).locator('.near-code > svg')).toHaveCount(0)
      const { nearby } = await (await request('state')).json()
      expect(nearby.harmonyUsb).toBe(true)
      expect(nearby.advertising).toBe(false)
      expect(rules.size).toBe(2)
      expect(await dialog(page).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBeTruthy()
      await click(page, '关闭 USB 发现')
      await expect(dialog(page)).toContainText('开启 USB 发现')
      expect(rules.size).toBe(0)
    },
    hdc,
  )
})

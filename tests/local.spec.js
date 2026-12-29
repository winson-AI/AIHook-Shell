import { test, expect } from '@playwright/test'

const click = (page, name) => page.getByRole('button', { name, exact: typeof name === 'string' }).click()
const row = (page, name) => page.locator('.local-row').filter({ hasText: name })

async function inventory(
  page,
  { cached = false, failOnce = false, modelState, modelIssue, engineering } = {},
) {
  const model = {
    kind: 'model',
    id: 'ollama:qwen3.5:9b',
    name: 'qwen3.5:9b',
    status: 'installed',
    detail: '本地文件 · 6 GB',
    adapter: true,
  }
  const result = {
    time: Date.now(),
    items: [
      {
        kind: 'cli',
        id: 'codex',
        name: 'Codex',
        status: 'ready',
        version: '0.179.0',
        detail: '版本检测通过',
        adapter: true,
      },
      {
        kind: 'cli',
        id: 'claude',
        name: 'Claude Code',
        status: 'ready',
        version: '2.1.0',
        detail: '版本检测通过',
        adapter: true,
      },
      { kind: 'cli', id: 'hermes', name: 'Hermes', status: 'ready', detail: '未配置适配器', adapter: false },
      {
        kind: 'cli',
        id: 'opencode',
        name: 'OpenCode',
        status: 'failed',
        detail: '缺少可执行文件',
        path: '~/.local/bin/opencode',
        adapter: true,
      },
      model,
      { kind: 'app', id: 'cursor', name: 'Cursor', status: 'running', detail: '正在运行', adapter: false },
      { kind: 'app', id: 'qoder', name: 'Qoder', status: 'installed', detail: '已安装', adapter: false },
      { kind: 'cli', id: 'pi', name: 'Pi', status: 'missing', detail: '未发现命令', adapter: false },
    ],
  }
  if (modelState) {
    result.items = result.items.filter((item) => item.kind !== 'model' && item.status !== 'missing')
    Object.assign(result, { modelState, modelIssue })
  }
  const endpoints = [{ id: 'c1', name: 'Codex', kind: 'cli', model: 'codex', url: '', hasKey: false }]
  const calls = { scans: [], pings: [], registrations: [], unexpected: [] }
  let snapshot = cached ? result : null
  // Every backend call terminates here. No CLI, model server or persistent workspace is accessed.
  await page.route('**/api/**', async (route) => {
    const req = route.request()
    const key = req.method() + ' ' + new URL(req.url()).pathname
    switch (key) {
      case 'GET /api/state':
        return route.fulfill({
          json: {
            task: null,
            endpoints,
            skills: [],
            history: [],
            session: { active: false },
            engineeringEnabled: !!engineering,
          },
        })
      case 'GET /api/engineering':
      case 'POST /api/engineering':
        return route.fulfill({ json: engineering(req.method() === 'POST' ? req.postDataJSON() : null) })
      case 'GET /api/local':
        return route.fulfill({ contentType: 'application/json', body: JSON.stringify(snapshot) })
      case 'POST /api/local/scan':
        calls.scans.push(req.postDataJSON())
        if (failOnce && calls.scans.length === 1) {
          return route.fulfill({ status: 503, json: { error: '模拟扫描失败' } })
        }
        snapshot = result
        return route.fulfill({ json: result })
      case 'POST /api/local/ping':
        calls.pings.push(req.postDataJSON())
        model.status = 'ready'
        model.detail = '本地响应已核验'
        return route.fulfill({ json: { ...model, ok: true } })
      case 'POST /api/endpoints': {
        const body = req.postDataJSON()
        calls.registrations.push(body)
        const endpoint = { ...body, id: 'c' + (endpoints.length + 1), hasKey: false }
        endpoints.push(endpoint)
        return route.fulfill({ json: endpoint })
      }
      default:
        calls.unexpected.push(key)
        return route.fulfill({ status: 400, json: { error: 'Unexpected mock request' } })
    }
  })
  await page.goto('/')
  await click(page, '智能体')
  await click(page, /扫描本机智能体/)
  await expect(page.getByRole('button', { name: '扫描并报到' })).toBeEnabled()
  return calls
}

test('on-demand CLI inventory, adapter eligibility and explicit local model response', async ({ page }) => {
  const calls = await inventory(page)
  expect(calls.scans).toEqual([])
  await click(page, '扫描并报到')
  await expect(page.getByText('3 个启动成功')).toBeVisible()
  await expect(page.getByText('1 个启动失败')).toBeVisible()
  expect(calls.scans).toEqual([{}])
  await expect(row(page, 'Codex')).toContainText('已添加')
  await expect(row(page, 'Hermes')).toContainText('仅检测')
  await expect(row(page, 'OpenCode').locator('button')).toHaveCount(0)
  await row(page, 'OpenCode').locator('summary').click()
  await expect(page.getByText('缺少可执行文件')).toBeVisible()
  await expect(page.getByText('~/.local/bin/opencode')).toBeVisible()
  await click(page, '添加 Claude Code')
  await expect(row(page, 'Claude Code')).toContainText('已添加')
  expect(calls.registrations[0]).toMatchObject({ kind: 'cli', model: 'claude' })

  await click(page, /本地模型/)
  const model = row(page, 'qwen3.5:9b')
  await expect(model).toContainText('已安装')
  await expect(model.getByRole('button', { name: '添加 qwen3.5:9b' })).toBeEnabled()
  await model.locator('summary').click()
  await expect(model.getByText(/加载模型/)).toBeVisible()
  expect(calls.pings).toEqual([])
  await click(page, '报到')
  await expect(model).toContainText('已响应')
  await expect(model.getByText('本地响应已核验')).toBeVisible()
  await click(page, '添加 qwen3.5:9b')
  await expect(model).toContainText('已添加')
  expect(calls.pings).toEqual([{ id: 'ollama:qwen3.5:9b' }])
  expect(calls.registrations).toHaveLength(2)
  expect(calls.registrations[1]).toMatchObject({
    kind: 'ollama',
    model: 'qwen3.5:9b',
  })
  await click(page, '管理连接')
  await expect(page.getByRole('button', { name: '配置实时团队' })).toBeVisible()
  expect(calls.unexpected).toEqual([])
})

test('mobile cached inventory, desktop status, missing tools and scan retry', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  const calls = await inventory(page, { cached: true, failOnce: true })
  await expect(row(page, 'Codex')).toBeVisible()
  expect(calls.scans).toHaveLength(0)
  await click(page, /桌面应用/)
  await expect(row(page, 'Cursor')).toContainText('运行中')
  await expect(row(page, 'Qoder')).toContainText('已安装')
  await expect(page.locator('.local-results button')).toHaveCount(0)
  await click(page, /未发现/)
  await expect(row(page, 'Pi')).toContainText('未发现')
  await click(page, '扫描并报到')
  await expect(page.getByRole('alert')).toContainText('模拟扫描失败')
  await expect(row(page, 'Pi')).toBeVisible()
  await click(page, '扫描并报到')
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(row(page, 'Claude Code')).toBeVisible()
  expect(await page.locator('.dialog-content').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  expect(calls).toEqual({ scans: [{}, {}], pings: [], registrations: [], unexpected: [] })
})

for (const [modelState, modelIssue, message] of [
  ['empty', undefined, /没有可用的本机模型/],
  ['unavailable', 'invalid', /格式/],
  ['unavailable', undefined, /11434/],
]) {
  test('model scan isolates ' + modelState + ' ' + modelIssue + ' from the Missing tab', async ({ page }) => {
    await inventory(page, { cached: true, modelState, modelIssue })
    await click(page, /本地模型/)
    await expect(page.locator('.local-results')).toContainText(message)
    await click(page, /未发现 0/)
    await expect(page.locator('.local-results')).toContainText('该类别暂无记录。', { timeout: 1000 })
  })
}

test('engineering requires separate cloud and test approvals and shows local/cloud counts', async ({
  page,
}) => {
  const calls = []
  const job = {
    id: 'proposal',
    workspace: '',
    goal: 'fix cache',
    project: 'demo',
    tests: ['server/run.test.mjs'],
    ui: [],
    usage: [],
    phase: 'ready',
    context: 'src/a.ts',
    contracts: ['example.test.js:10 assert.equal(row.state, 1)'],
    checks: [],
  }
  await inventory(page, {
    engineering: (request) => {
      if (request) {
        calls.push(request)
        if (request.action === 'propose')
          Object.assign(job, {
            phase: 'approval',
            draft: 'draft',
            originalReview: { verdict: 'revise', reason: 'missing field' },
            corrections: [{ before: 'wrongName', after: 'state' }],
            edits: [{ file: 'src/a.ts', start: 1, end: 1, text: 'const a=1' }],
            usage: [
              { provider: 'ollama', inputTokens: 10, outputTokens: 15 },
              { provider: 'codex', inputTokens: 40, outputTokens: 60 },
            ],
          })
        else Object.assign(job, { phase: 'blocked', checks: [{ name: 'build', ok: false }] })
      }
      return job
    },
  })
  await page.getByText(/自动提取的测试契约/).click()
  await expect(page.getByText(/example.test.js:10/)).toBeVisible()
  await click(page, '发送选定代码并生成补丁')
  await page.getByText(/本地纠错/).click()
  await expect(page.getByText('wrongName')).toBeVisible()
  await expect(page.getByText('本地 25 · 云端 100 tokens')).toBeVisible()
  expect(calls).toHaveLength(1)
  await page.getByText('src/a.ts · 1–1').click()
  await expect(page.getByText('const a=1')).toBeVisible()
  await click(page, '确认补丁并运行验收')
  await expect(page.getByText('build ✗')).toBeVisible()
  expect(calls).toEqual(['propose', 'verify'].map((action) => ({ action, id: job.id, approved: true })))
})

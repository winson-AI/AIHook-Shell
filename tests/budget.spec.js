import { readFile } from 'node:fs/promises'
import { test, expect } from '@playwright/test'

const button = (container, name) => container.getByRole('button', { name, exact: true })

async function workspace(page, fields = {}) {
  const posts = []
  const endpoints = ['Codex', 'Gemini'].map((name) => ({ id: name, name, kind: 'cli', model: name, url: '' }))
  const task = {
    id: 'previous',
    title: '费用回归',
    mode: 'live',
    status: 'needs_review',
    createdAt: 1,
    prompt: '本地测试',
    result: '原稿内容',
    discussion: 'focused',
    maxRounds: 2,
    participants: endpoints.map(({ id, name }, i) => ({
      id,
      name,
      role: 'Review',
      auditorId: endpoints[1 - i].id,
      auditorName: endpoints[1 - i].name,
    })),
    events: [],
    skills: [],
    files: [],
    ...fields,
  }
  await page.route('**/api/**', (route) => {
    const path = new URL(route.request().url()).pathname
    if (path === '/api/tasks') {
      posts.push(route.request().postDataJSON())
      task.id = 'task-' + posts.length
      return route.fulfill({ json: { id: task.id } })
    }
    if (path !== '/api/state') return route.abort()
    return route.fulfill({
      json: { task, endpoints, history: [task], session: { active: false }, skills: [] },
    })
  })
  await page.goto('/')
  await expect(page.getByTitle('打开任务历史')).toContainText(task.title)
  return posts
}

async function confirm(page) {
  await page.getByLabel('任务内容').fill('请核对进展')
  await button(page, '发送任务').click()
  return page.getByRole('dialog')
}

test('live defaults, explicit incremental handoff and full discussion have distinct request payloads', async ({
  page,
}) => {
  const posts = await workspace(page)
  const dialog = await confirm(page)
  const send = button(dialog, '确认并开始协作')
  const include = button(dialog, '附上当前任务和成果作为上下文')
  const delta = button(dialog, '增量交接')
  const compact = button(dialog, '精简 CLI 上下文')
  await expect(compact).toHaveAttribute('aria-pressed', 'true')
  await expect(compact).toContainText('审计保持独立')
  await expect(compact).toContainText('本机保留原生会话')
  await expect(button(dialog, '按需审计')).toHaveAttribute('aria-pressed', 'true')
  await expect(button(dialog, '按需审计')).toContainText('最多 8 次调用')
  await expect(button(dialog, '完整审计')).toContainText('最多 18 次调用')
  await expect(dialog).toContainText('首轮最多 5 次，后续每轮最多 3 次')
  await expect(dialog).toContainText('定向讨论仅由汇总者')
  await expect(dialog.getByLabel('Token 预算')).toHaveValue('100000')
  await expect(dialog.getByLabel('调用次数上限')).toHaveValue('8')
  await expect(delta).toHaveCount(0)
  await send.click()
  await expect(dialog).toHaveCount(0)
  expect(posts[0]).toMatchObject({
    auditMode: 'adaptive',
    compactCli: true,
    tokenBudget: 100000,
    callBudget: 8,
    discussion: 'focused',
  })
  expect(posts[0]).not.toHaveProperty('incremental')
  expect(posts[0]).not.toHaveProperty('parentId')
  await confirm(page)
  await include.click()
  await expect(delta).toHaveAttribute('aria-pressed', 'true')
  await send.click()
  await expect(dialog).toHaveCount(0)
  expect(posts[1]).toMatchObject({ auditMode: 'adaptive', incremental: true, parentId: 'task-1' })
  await confirm(page)
  await button(dialog, '完整审计').click()
  await compact.click()
  await expect(dialog).toContainText('要求逐字引用')
  await expect(dialog.getByLabel('调用次数上限')).toHaveValue('18')
  await include.click()
  await delta.click()
  await dialog.getByLabel('Token 预算').clear()
  await dialog.getByLabel('调用次数上限').clear()
  await send.click()
  await expect(dialog).toHaveCount(0)
  expect(posts[2]).toMatchObject({
    auditMode: 'full',
    compactCli: false,
    incremental: false,
    parentId: 'task-2',
  })
  expect(posts[2]).not.toHaveProperty('callBudget')
  expect(posts[2]).not.toHaveProperty('tokenBudget')
  await confirm(page)
  await expect(compact).toHaveAttribute('aria-pressed', 'true')
  await expect(dialog.getByLabel('Token 预算')).toHaveValue('100000')
  await expect(dialog.getByLabel('调用次数上限')).toHaveValue('8')
})

test('limits reject invalid input and preserve custom values on narrow English screens', async ({ page }) => {
  const posts = await workspace(page, { maxRounds: 1 })
  await page.locator('.language-quick select').selectOption('en')
  await page.setViewportSize({ width: 360, height: 720 })
  await page.getByLabel('Task prompt').fill('Check progress')
  await button(page, 'Send task').click()
  const dialog = page.getByRole('dialog')
  const tokens = dialog.getByLabel('Token budget')
  const calls = dialog.getByLabel('Call limit')
  const start = button(dialog, 'Confirm and start')
  await expect(calls).toHaveValue('5')
  await expect(dialog).toContainText('can exceed the token budget')
  for (const invalid of ['0', '-1', '1.5', '1e2', '10000001']) {
    await tokens.fill(invalid)
    await expect(start).toBeDisabled()
    await expect(dialog.getByRole('alert')).toBeVisible()
  }
  await tokens.fill('10000000')
  await calls.fill('101')
  await expect(start).toBeDisabled()
  await calls.fill('100')
  await expect(start).toBeEnabled()
  await calls.fill('4')
  await button(dialog, 'Full review').click()
  await expect(calls).toHaveValue('4')
  await expect(dialog.getByRole('status')).toContainText('up to 9 calls')
  expect(
    await dialog.locator('.dialog-content').evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1)
  expect(posts).toEqual([])
  await start.click()
  await expect(dialog).toHaveCount(0)
  expect(posts[0]).toMatchObject({ auditMode: 'full', tokenBudget: 10000000, callBudget: 4 })
})

test('review-only budgets are editable without enabling a new round of proposals', async ({ page }) => {
  const posts = await workspace(page, { canRecheck: true })
  await button(page, '审计').click()
  await button(page, '复核原稿').click()
  const dialog = page.getByRole('dialog')
  const start = button(dialog, '确认并复核原稿')
  await button(dialog, '精简 CLI 上下文').click()
  await expect(dialog.getByLabel('调用次数上限')).toHaveValue('2')
  await dialog.getByLabel('调用次数上限').fill('0')
  await expect(start).toBeDisabled()
  await dialog.getByLabel('调用次数上限').clear()
  await dialog.getByLabel('Token 预算').fill('1234')
  await start.click()
  await expect(dialog).toHaveCount(0)
  expect(posts[0]).toMatchObject({
    recheck: true,
    parentId: 'previous',
    tokenBudget: 1234,
    compactCli: false,
  })
  for (const key of ['incremental', 'auditMode', 'callBudget']) expect(posts[0]).not.toHaveProperty(key)
})

test('usage and stop reason appear in history, activity and an export even without a review', async ({
  page,
}) => {
  await workspace(page, {
    usage: {
      calls: 2,
      inputTokens: 1200,
      outputTokens: 80,
      cachedTokens: 700,
      estimatedCalls: 1,
      stop: 'tokens',
    },
    auditMode: 'adaptive',
    incremental: true,
    tokenBudget: 1000,
    callBudget: 8,
  })
  const total = '2 / 8 次调用 · ≈1,280 / 1,000 tokens'
  const usage = page.locator('.task-usage')
  await expect(usage).toContainText(total)
  await expect(usage).toContainText('预算不足')
  await page.getByTitle('打开任务历史').click()
  await expect(page.getByRole('dialog')).toContainText(total)
  await expect(page.getByRole('dialog')).toContainText('预算不足')
  await button(page, '关闭').click()
  await page.locator('.language-quick select').selectOption('en')
  await page.setViewportSize({ width: 360, height: 720 })
  await page.getByTitle('Open activity').click()
  await usage.locator('summary').click()
  await expect(usage).toContainText('Input 1,200 (cached 700) · Output 80')
  expect(await usage.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await button(page, 'Audit').click()
  const download = page.waitForEvent('download')
  await page.getByTitle('Export audit log').click()
  const report = await readFile(await (await download).path(), 'utf8')
  expect(report).toContain('2 / 8 calls · ≈1,280 / 1,000 tokens')
  expect(report).toContain('Input 1,200 (cached 700) · Output 80')
  expect(report).toContain('Adaptive review · Incremental handoff')
  expect(report).toContain('Stopped at token budget')
})

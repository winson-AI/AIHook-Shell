import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'

const text = 'Verify the package.\nRead the summary and verify the download.'
const edited = text.replace('summary', 'release notes')
const hash = 'ab65'.repeat(16)
const vote = (name, messageId) => ({
  name,
  messageId,
  time: 111,
  checked: ['H1'],
  quotes: ['Verify the package.'],
  text: 'Verified the package and the download.',
})
const proof = {
  id: 'receipt-id',
  hash,
  sourceId: 'origin',
  issuedAt: 120,
  expiresAt: Date.now() + 600000,
  votes: [vote('Codex', 'm8'), vote('Gemini', 'm9')],
}
const click = (page, name) => page.getByRole('button', { name, exact: true }).click()
async function open(page, options = {}) {
  const posts = [],
    plans = []
  const endpoints = ['Codex', 'Gemini'].map((name, i) => ({
    id: String(i),
    name,
    kind: 'cli',
    model: name.toLowerCase(),
    url: '',
  }))
  const participants = endpoints.map(({ name, id }, i) => ({
    name,
    id,
    role: name,
    auditorId: endpoints[1 - i].id,
    auditorName: endpoints[1 - i].name,
  }))
  const task = {
    id: 'repeat',
    mode: 'live',
    status: 'completed',
    auditMode: 'adaptive',
    discussion: 'focused',
    maxRounds: 2,
    title: 'Release check',
    prompt: 'Review the package',
    createdAt: 121,
    participants,
    events: [
      {
        stage: 'synthesis',
        kind: 'message',
        agentId: '0',
        messageId: 'm1',
        text,
        round: 1,
        time: 123,
        cacheHit: true,
        cacheAuthor: 'Codex',
      },
      { stage: 'complete', kind: 'result', text, round: 1, time: 123 },
    ],
    result: text,
    sharedCache: true,
    reuseAudits: true,
    cacheHit: true,
    canReviewDraft: true,
    receipt: proof,
    reviewAction: 'reuse',
    preflightModel: 'local-model',
    usage: { calls: 0, inputTokens: 0, outputTokens: 0, estimatedCalls: 0, cachedTokens: 0 },
    files: [],
    skills: [],
    pending: [],
    requests: [],
    ...options,
  }
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    if (path === '/api/review-plan') {
      const body = route.request().postDataJSON()
      plans.push(body)
      const result = body.force
        ? { mode: 'full', calls: 2, reason: 'forced' }
        : body.text === text
          ? { mode: 'reuse', calls: 0, reason: 'identical' }
          : body.text === edited
            ? {
                mode: 'delta',
                calls: 1,
                reviewer: 'Gemini',
                reason: 'oneLine',
                oldLine: text.split('\n')[1],
                newLine: edited.split('\n')[1],
              }
            : { mode: 'blocked', calls: 0, errors: ['Validation failed'] }
      return route.fulfill({ json: result })
    }
    if (path === '/api/review-draft') {
      posts.push(route.request().postDataJSON())
      return route.fulfill({ json: { id: 'review-job' } })
    }
    if (path === '/api/receipts/clear') {
      posts.push({ clear: true })
      task.canReviewDraft = false
      return route.fulfill({ json: { ok: true } })
    }
    if (path === '/api/state')
      return route.fulfill({
        json: {
          task,
          endpoints,
          history: [task],
          session: { active: false },
          skills: [],
          receiptStore: { count: task.canReviewDraft ? 2 : 0, restored: task.canReviewDraft ? 2 : 0 },
        },
      })
    return route.abort()
  })
  await page.goto('/')
  await expect(page.getByTitle('打开任务历史')).toContainText('Release check')
  await click(page, '审计')
  return { posts, plans }
}
test('receipt reuse is attributed, exports source evidence, and never fabricates fresh votes', async ({
  page,
}) => {
  const { posts } = await open(page)
  const box = page.locator('.receipt-box')
  await expect(box).toContainText('已复用审计凭证 · 0 次调用')
  await expect(page.locator('.audit-summary')).toContainText('当前任务新增审计意见 0')
  await expect(page.locator('.audit-summary')).not.toContainText('0 / 2')
  await box.locator('summary').click()
  await expect(box).toContainText('来源任务 origin')
  await expect(box).toContainText('Codex · m8')
  await expect(box).toContainText('Gemini · m9')
  const download = page.waitForEvent('download')
  await page.getByTitle('导出审计记录').click()
  const report = await readFile(await (await download).path(), 'utf8')
  for (const needle of ['0 次调用', hash, 'origin', 'm8', 'm9', 'receipt-id', 'Verify the package.'])
    expect(report).toContain(needle)
  await click(page, '修改或重新复核')
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('稿件一致 · 0 次调用')
  await expect(dialog.getByLabel('调用次数上限')).toHaveCount(0)
  await click(dialog, '确认复用凭证')
  await expect(dialog).toHaveCount(0)
  expect(posts).toEqual([{ text, id: 'repeat', force: false, expectedMode: 'reuse' }])
})
test('local preview never submits on typing, invalidates stale plans and gates a single delta', async ({
  page,
}) => {
  const { posts, plans } = await open(page)
  await click(page, '修改或重新复核')
  const dialog = page.getByRole('dialog')
  const input = dialog.getByLabel('待复核正文')
  await expect(dialog).toContainText('0 次调用')
  await input.fill('invalid draft')
  await expect(dialog.getByRole('button', { name: '确认复核' })).toBeDisabled()
  await expect(dialog).toContainText('Validation failed')
  await input.fill(edited)
  await expect(dialog).toContainText('增量复核 · 1 次调用')
  await expect(dialog.locator('ins')).toContainText('release notes')
  await expect(dialog.getByLabel('调用次数上限')).toHaveValue('1')
  await dialog.getByLabel('强制完整双审').check()
  await expect(dialog).toContainText('完整双审 · 2 次调用')
  await expect(dialog.getByLabel('调用次数上限')).toHaveValue('2')
  await dialog.getByLabel('强制完整双审').uncheck()
  await expect(dialog).toContainText('增量复核 · 1 次调用')
  expect(posts).toEqual([])
  expect(plans.length).toBeGreaterThanOrEqual(5)
  await click(dialog, '确认复核')
  await expect(dialog).toHaveCount(0)
  expect(posts[0]).toMatchObject({
    id: 'repeat',
    text: edited,
    expectedMode: 'delta',
    callBudget: 1,
    force: false,
  })
})
test('English receipt details and full-review confirmation fit a small screen', async ({ page }) => {
  const { posts } = await open(page)
  await page.locator('.language-quick select').selectOption('en')
  await click(page, 'Edit or review again')
  await page.setViewportSize({ width: 360, height: 740 })
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Draft to review').fill(edited)
  await expect(dialog).toContainText('Incremental review · 1 call')
  expect(
    await dialog.locator('.dialog-content').evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1)
  await dialog.getByLabel('Force full review').check()
  await expect(dialog).toContainText('Full review · 2 calls')
  await dialog.getByLabel('Call limit').fill('1')
  await expect(dialog.getByRole('button', { name: 'Confirm review' })).toBeDisabled()
  await dialog.getByLabel('Call limit').fill('2')
  await click(dialog, 'Confirm review')
  await expect(dialog).toHaveCount(0)
  expect(posts[0]).toMatchObject({ expectedMode: 'full', force: true, callBudget: 2 })
})
test('a historical delta separates inherited coverage and the one reviewer', async ({ page }) => {
  await open(page, {
    canReviewDraft: false,
    reviewAction: 'delta',
    receipt: {
      ...proof,
      baseId: 'base',
      baseHash: hash,
      change: {
        line: 2,
        before: 'Read the summary.',
        after: 'Read the release notes.',
        vote: vote('Gemini', 'm2'),
      },
    },
  })
  await expect(page.locator('.receipt-box')).toContainText('第 2 行由 Gemini 复核')
  await expect(page.locator('.receipt-box')).toContainText('凭证已失效')
  await expect(page.getByRole('button', { name: '修改或重新复核' })).toHaveCount(0)
  await page.locator('.receipt-box summary').click()
  await expect(page.locator('.receipt-box ins')).toContainText('release notes')
})

test('restored approvals are labeled and clearing them requires confirmation without deleting history', async ({
  page,
}) => {
  const { posts } = await open(page, { restoredReceipt: true, receiptDays: 7 })
  await expect(page.locator('.receipt-box')).toContainText('重启后复用凭证 · 0 次调用')
  await expect(page.locator('.receipt-box')).toContainText('本机保存 · 最长 7 天')
  await page.getByTitle('设置', { exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('已保存 2 份 · 本次启动恢复 2 份')
  await click(dialog, '清除审计凭证')
  await click(dialog, '取消')
  expect(posts).toEqual([])
  await click(dialog, '清除审计凭证')
  await click(dialog, '确认清除')
  await expect(dialog).toContainText('已保存 0 份')
  expect(posts).toEqual([{ clear: true }])
  await page.keyboard.press('Escape')
  await expect(page.locator('.receipt-box')).toContainText('凭证已失效')
  await expect(page.getByTitle('打开任务历史')).toContainText('Release check')
})

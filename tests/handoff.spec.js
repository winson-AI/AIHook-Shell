import { readFile } from 'node:fs/promises'
import { test, expect } from '@playwright/test'

const issue = { id: 'B3', name: 'Codex', round: 2, final: true, text: '补充离线验收条件。' }

async function openAudit(page, fields, { connections, posts } = {}) {
  const endpoints = ['Codex', 'Gemini'].map((name) => ({
    id: name,
    name,
    kind: 'cli',
    model: name.toLowerCase(),
    url: '',
  }))
  const task = {
    id: 'review-test',
    mode: 'live',
    title: '交接测试',
    prompt: '核对交接',
    result: '示例稿',
    status: 'completed',
    createdAt: 1,
    maxRounds: 2,
    skills: [],
    files: [],
    participants: endpoints.map(({ id, name }, i) => ({
      id,
      name,
      role: 'Review',
      auditorId: endpoints[1 - i].id,
      auditorName: endpoints[1 - i].name,
    })),
    events: [],
    ...fields,
  }
  await page.route('**/api/**', (route) => {
    const path = new URL(route.request().url()).pathname
    if (posts && path === '/api/tasks') {
      posts.push(route.request().postDataJSON())
      Object.assign(task, { recheckOf: task.id, id: 'new-review', canRecheck: false, status: 'completed' })
      return route.fulfill({ json: { id: task.id } })
    }
    if (path !== '/api/state') return route.abort()
    return route.fulfill({
      json: {
        task,
        endpoints: connections ?? endpoints,
        session: { active: false },
        history: [],
        skills: [],
      },
    })
  })
  await page.goto('/')
  await expect(page.getByTitle('打开任务历史')).toContainText(task.title)
  await page.getByRole('button', { name: '审计', exact: true }).click()
}

test('open and carried issues are distinct from a single reviewer check in the audit view and export', async ({
  page,
}) => {
  await openAudit(page, {
    status: 'needs_review',
    parentTitle: '旧任务',
    handoff: [issue],
    pending: [issue, { ...issue, id: 'B4', name: 'Gemini', final: false, text: '明确空列表的处理。' }],
    events: [
      {
        kind: 'review',
        stage: 'audit',
        agentId: 'Gemini',
        issueId: 'B4',
        round: 2,
        time: 1,
        verdict: 'revise',
        text: '明确空列表的处理。',
      },
      {
        kind: 'review',
        stage: 'audit',
        final: true,
        agentId: 'Codex',
        round: 1,
        time: 2,
        verdict: 'pass',
        text: '已核实离线处理。',
        checked: ['B3'],
      },
    ],
  })
  const open = page.locator('.feed .review-issues.unresolved')
  await expect(open.locator('summary')).toHaveText('未决意见 · 2 项')
  await open.locator('summary').click()
  await expect(open).toContainText('B4 · Gemini · 第 2 轮 · 提案审计')
  await expect(page.locator('.event-title .warn')).toHaveText('需修订 · B4')
  await expect(page.locator('.review-checked')).toHaveText('已核对 · B3')
  await page.getByText('上次带入 · 1 项').click()
  await page.locator('.language-quick select').selectOption('en')
  await expect(page.locator('.review-checked')).toHaveText('Checked · B3')
  const pending = page.waitForEvent('download')
  await page.getByTitle('Export audit log').click()
  const log = await readFile(await (await pending).path(), 'utf8')
  expect(log).toContain('Continued from · 旧任务')
  expect(log).toContain('Carried over · 1')
  expect(log).toContain('Open issues · 2')
  expect(log).toContain('B3 · Codex · Round 2 · Final review')
  expect(log).toContain('明确空列表的处理。')
  expect(log).toContain('Checked · B3')
  expect(log).toContain('Revise · B4')
  await page.setViewportSize({ width: 360, height: 800 })
  await page.getByTitle('Open activity').click()
  await expect(open).toContainText('Open issues · 2')
  expect(await open.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
})

test('including a previous result previews the open issues that will be sent', async ({ page }) => {
  await openAudit(page, { status: 'needs_review', pending: [issue], handoff: [] })
  await page.getByLabel('任务内容').fill('继续处理交接')
  await page.getByTitle('发送任务').click()
  const dialog = page.getByRole('dialog')
  const include = dialog.getByRole('button', { name: '附上当前任务和成果作为上下文' })
  await expect(dialog.locator('.review-issues')).toHaveCount(0)
  await include.click()
  await expect(dialog).toContainText('未决意见清单也将发给以上连接')
  await dialog.locator('.review-issues summary').click()
  await expect(dialog.locator('.review-issues section')).toContainText(issue.text)
  await include.click()
  await expect(dialog.locator('.review-issues')).toHaveCount(0)
})

test('zero open issues are distinct from missing fields in older tasks', async ({ page }) => {
  await openAudit(page, { pending: [], handoff: [] })
  await expect(page.locator('.review-issues')).toHaveText('未决意见 · 0 项')
  await openAudit(page, {})
  await expect(page.locator('.review-issues')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '复核原稿' })).toHaveCount(0)
})

test('a fresh review confirms actual recipients and leaves unsent input untouched', async ({ page }) => {
  const posts = []
  const connections = [
    { id: 'new-g', name: 'Gemini', kind: 'openai', url: 'https://example.invalid/v1', model: 'model-g' },
    { id: 'new-c', name: 'Codex', kind: 'cli', url: '', model: 'codex' },
  ]
  await openAudit(page, { status: 'needs_review', canRecheck: true }, { connections, posts })
  const draft = page.getByLabel('任务内容')
  await draft.fill('保留未发送的草稿')
  await page.getByRole('button', { name: '复核原稿' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('最多调用 2 次')
  await expect(dialog).toContainText('https://example.invalid/v1')
  await expect(dialog).toContainText('Gemini 审计 Codex')
  await expect(dialog).toContainText('本地 CLI · codex')
  expect(posts).toEqual([])
  await dialog.getByRole('button', { name: '确认并复核原稿' }).click()
  await expect(page.locator('.feed')).toContainText('仅复核原合并稿')
  await expect(draft).toHaveValue('保留未发送的草稿')
  expect(posts).toEqual([
    {
      mode: 'live',
      parentId: 'review-test',
      recheck: true,
      compactCli: true,
      tokenBudget: 100000,
      callBudget: 2,
      participants: [
        { id: 'new-c', role: 'Review', auditorId: 'new-g' },
        { id: 'new-g', role: 'Review', auditorId: 'new-c' },
      ],
    },
  ])
})

test('missing original connections prevent a review from the result tab', async ({ page }) => {
  await openAudit(page, { status: 'needs_review', canRecheck: true }, { connections: [] })
  await page.getByRole('button', { name: '成果', exact: true }).click()
  await page.getByRole('button', { name: '复核原稿' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('Codex、Gemini')
  await expect(dialog.getByRole('button', { name: '添加连接' })).toBeVisible()
  await expect(dialog.getByRole('button', { name: '确认并复核原稿' })).toHaveCount(0)
})

test('a revision is only submitted after explicit confirmation and can be discarded', async ({ page }) => {
  const posts = []
  await openAudit(
    page,
    {
      status: 'needs_review',
      canRecheck: true,
      events: [
        { kind: 'message', stage: 'synthesis', text: 'Original draft', round: 1, agentId: 'Codex', time: 1 },
      ],
    },
    { posts },
  )
  await page.getByRole('button', { name: '复核原稿' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByText('按意见修订后复核').click()
  const text = dialog.getByLabel('修订稿', { exact: true })
  await expect(text).toHaveValue('Original draft')
  await text.fill('unsaved changes')
  await dialog.getByText('放弃修改，复核原稿').click()
  await dialog.getByText('按意见修订后复核').click()
  await expect(text).toHaveValue('Original draft')
  await text.fill('  ')
  await expect(dialog.getByText('确认并复核修订稿')).toBeDisabled()
  await text.fill('Amended draft')
  expect(posts).toEqual([])
  await dialog.getByText('确认并复核修订稿').click()
  await expect(dialog).toHaveCount(0)
  expect(posts).toHaveLength(1)
  expect(posts[0].amendment).toBe('Amended draft')
  expect(posts[0].parentId).toBe('review-test')
})

import { readFile } from 'node:fs/promises'
import { test, expect } from '@playwright/test'

const button = (container, name) => container.getByRole('button', { name, exact: true })

async function workspace(page, fields = {}, lightModels, preflightModel, lessons = []) {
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
    if (path === '/api/lessons') return route.fulfill({ json: { matches: lessons } })
    if (path === '/api/tasks') {
      posts.push(route.request().postDataJSON())
      task.id = 'task-' + posts.length
      return route.fulfill({ json: { id: task.id } })
    }
    if (path !== '/api/state') return route.abort()
    return route.fulfill({
      json: {
        task,
        endpoints,
        lightModels,
        preflightModel,
        history: [task],
        session: { active: false },
        skills: [],
      },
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
  const tiers = button(dialog, '分级路由')
  await expect(button(dialog, '本地预审')).toBeDisabled()
  await expect(dialog).toContainText('AIHOOK_PREFLIGHT_MODEL')
  await expect(tiers).toHaveAttribute('aria-pressed', 'true')
  await expect(tiers).toContainText('未配置轻量模型')
  await expect(dialog).toContainText('断点以明文保存在本机，不保存登录凭据')
  await expect(dialog).toContainText('增量审计重点复查改动和未决意见')
  await expect(dialog).toContainText('每版新稿都需全体通过')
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
    tiered: true,
    tokenBudget: 100000,
    callBudget: 8,
    discussion: 'focused',
  })
  expect(posts[0]).not.toHaveProperty('incremental')
  expect(posts[0]).not.toHaveProperty('parentId')
  for (const key of ['preflight', 'sharedCache', 'rules']) expect(posts[0]).not.toHaveProperty(key)
  await confirm(page)
  await include.click()
  await expect(delta).toHaveAttribute('aria-pressed', 'true')
  await send.click()
  await expect(dialog).toHaveCount(0)
  expect(posts[1]).toMatchObject({ auditMode: 'adaptive', incremental: true, parentId: 'task-1' })
  await confirm(page)
  await button(dialog, '完整审计').click()
  await compact.click()
  await expect(tiers).toHaveCount(0)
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
    tiered: false,
    incremental: false,
    parentId: 'task-2',
  })
  expect(posts[2]).not.toHaveProperty('callBudget')
  expect(posts[2]).not.toHaveProperty('tokenBudget')
  await confirm(page)
  await expect(compact).toHaveAttribute('aria-pressed', 'true')
  await expect(tiers).toHaveAttribute('aria-pressed', 'true')
  await expect(dialog.getByLabel('Token 预算')).toHaveValue('100000')
  await expect(dialog.getByLabel('调用次数上限')).toHaveValue('8')
})

test('limits reject invalid input and preserve custom values on narrow English screens', async ({ page }) => {
  const posts = await workspace(page, { maxRounds: 1 }, { codex: 'small-test-c', gemini: 'small-test-g' })
  await page.locator('.language-quick select').selectOption('en')
  await page.setViewportSize({ width: 360, height: 720 })
  await page.getByLabel('Task prompt').fill('Check progress')
  await button(page, 'Send task').click()
  const dialog = page.getByRole('dialog')
  const tokens = dialog.getByLabel('Token budget')
  const calls = dialog.getByLabel('Call limit')
  const start = button(dialog, 'Confirm and start')
  const tiers = button(dialog, 'Tiered routing')
  await expect(tiers).toContainText('Codex → small-test-c')
  await expect(tiers).toContainText('Gemini → small-test-g')
  await expect(tiers).toContainText('Synthesis and reviews always use standard models')
  await expect(dialog).toContainText('plain-text checkpoint')
  await tiers.click()
  await expect(tiers).toHaveAttribute('aria-pressed', 'false')
  await expect(tiers).not.toContainText('small-test-c')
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
  expect(posts[0]).toMatchObject({
    auditMode: 'full',
    compactCli: true,
    tiered: false,
    tokenBudget: 10000000,
    callBudget: 4,
  })
})

test('review-only budgets are editable without enabling a new round of proposals', async ({ page }) => {
  const posts = await workspace(page, { canRecheck: true }, {}, 'local-test')
  await button(page, '审计').click()
  await button(page, '复核原稿').click()
  const dialog = page.getByRole('dialog')
  const start = button(dialog, '确认并复核原稿')
  await expect(button(dialog, '分级路由')).toHaveCount(0)
  await expect(button(dialog, '本地预审')).toHaveCount(0)
  await expect(dialog).toContainText('断点以明文保存在本机')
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
  for (const key of ['incremental', 'auditMode', 'callBudget', 'tiered'])
    expect(posts[0]).not.toHaveProperty(key)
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

test('an attachment excludes persistent checkpoints without changing the selected routes', async ({
  page,
}) => {
  const posts = await workspace(page, {}, { gemini: 'compact-g' }, 'local-test')
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'brief.txt', mimeType: 'text/plain', buffer: Buffer.from('test') })
  await expect(page.locator('.chips')).toContainText('brief.txt')
  const dialog = await confirm(page)
  await expect(dialog).not.toContainText('断点以明文')
  await expect(button(dialog, '本地预审')).toHaveCount(0)
  await expect(button(dialog, '分级路由')).toContainText('Gemini → compact-g')
  await expect(button(dialog, '分级路由')).not.toContainText('Codex →')
  await button(dialog, '确认并开始协作').click()
  await expect(dialog).toHaveCount(0)
  expect(posts[0]).toMatchObject({ tiered: true, compactCli: true })
})

test('per-call model choices are labelled and exported only when reported', async ({ page }) => {
  const request = {
    inputTokens: 70,
    outputTokens: 30,
    cachedTokens: 0,
    estimated: false,
    reused: false,
    savedBytes: 0,
    failed: false,
  }
  await workspace(page, {
    usage: { calls: 3, inputTokens: 210, outputTokens: 90, cachedTokens: 0, estimatedCalls: 0 },
    requests: [
      { ...request, name: 'Codex', stage: 'brainstorm', tier: 'light', model: 'light-c' },
      { ...request, name: 'Codex', stage: 'synthesis', tier: 'standard', model: 'standard-c' },
      { ...request, name: 'Gemini', stage: 'audit', tier: 'standard', incrementalAudit: true, reused: true },
    ],
  })
  await button(page, '审计').click()
  await page.locator('.task-usage > summary').click()
  await page.locator('.request-usage summary').click()
  const lines = page.locator('.request-usage li')
  await expect(lines.nth(0)).toContainText('Codex · 独立提案 · 轻量 · light-c')
  await expect(lines.nth(1)).toContainText('Codex · 汇总方案 · 标准 · standard-c')
  await expect(lines.nth(2)).toContainText('Gemini · 交叉审计 · 标准 · 增量审计 · 复用成功 · 输入')
  await page.locator('.language-quick select').selectOption('en')
  const pending = page.waitForEvent('download')
  await page.getByTitle('Export audit log').click()
  const report = await readFile(await (await pending).path(), 'utf8')
  expect(report).toContain('Codex · Proposals · Light · light-c')
  expect(report).toContain('Codex · Synthesis · Standard · standard-c')
  expect(report).toContain('Gemini · Peer review · Standard · Incremental review · Reused · Input')
})

test('preflight replaces proposal routing, adjusts limits and explains exactly what reviewers receive', async ({
  page,
}) => {
  const pending = [{ id: 'B1', name: 'Gemini', round: 1, final: true, text: '补充示例。' }]
  const posts = await workspace(page, { pending }, { codex: 'cx-lite' }, 'draft-model')
  const dialog = await confirm(page)
  const local = button(dialog, '本地预审')
  const cache = button(dialog, '共享上下文缓存')
  const compact = button(dialog, '精简 CLI 上下文')
  const calls = dialog.getByLabel('调用次数上限')
  await expect(local).toHaveAttribute('aria-pressed', 'false')
  await expect(cache).toHaveCount(0)
  await expect(local).toContainText('Ollama · draft-model')
  await expect(calls).toHaveValue('8')
  await local.click()
  await expect(button(dialog, '分级路由')).toHaveCount(0)
  await expect(dialog).not.toContainText('定向讨论仅由汇总者')
  const reuseAudits = button(dialog, '复用审计凭证')
  await expect(reuseAudits).toHaveAttribute('aria-pressed', 'true')
  await expect(dialog).toContainText('凭证命中时 0 次')
  await reuseAudits.click()
  await expect(dialog).toContainText('缓存命中时 2 次')
  await reuseAudits.click()
  await expect(cache).toHaveAttribute('aria-pressed', 'true')
  const lifetime = dialog.getByLabel('凭证保存时长')
  await expect(lifetime).toHaveValue('7')
  await expect(lifetime).toContainText('15 分钟')
  await lifetime.selectOption('0')
  await expect(dialog).toContainText('退出即清除')
  await lifetime.selectOption('30')
  await expect(dialog).toContainText('命中不续期')
  await expect(cache).toContainText('双审通过的最终稿（含成员修订稿）')
  await expect(local).toContainText('旧稿正文保留在工作台')
  await expect(calls).toHaveValue('7')
  await compact.click()
  await expect(local).toHaveCount(0)
  await expect(calls).toHaveValue('8')
  await compact.click()
  await button(dialog, '完整审计').click()
  await expect(cache).toHaveCount(0)
  await expect(local).toHaveCount(0)
  await expect(calls).toHaveValue('18')
  await button(dialog, '按需审计').click()
  await expect(calls).toHaveValue('7')
  await button(dialog, '附上当前任务和成果作为上下文').click()
  await expect(dialog).toContainText('CLI 终审会收到新稿和完整未决意见（含证据）')
  await button(dialog, '增量交接').click()
  await expect(dialog).not.toContainText('CLI 终审会收到新稿和完整未决意见')
  await expect(dialog).toContainText('带入原有上下文')
  await button(dialog, '增量交接').click()
  await button(dialog, '确认并开始协作').click()
  await expect(dialog).toHaveCount(0)
  expect(posts[0]).toMatchObject({
    preflight: true,
    sharedCache: true,
    reuseAudits: true,
    receiptDays: 30,
    compactCli: true,
    tiered: false,
    autoRules: true,
    autoRepair: true,
    callBudget: 7,
    incremental: true,
    parentId: 'previous',
  })
  expect(posts[0]).not.toHaveProperty('rules')
  expect(posts[0]).not.toHaveProperty('preflightModel')
  await confirm(page)
  await expect(local).toHaveAttribute('aria-pressed', 'false')
  await expect(button(dialog, '分级路由')).toHaveAttribute('aria-pressed', 'true')
})

test('local validation handles case, Unicode, contradictory phrases and integer boundaries on mobile', async ({
  page,
}) => {
  const posts = await workspace(page, { maxRounds: 1 }, {}, 'draft-model')
  await page.locator('.language-quick select').selectOption('en')
  await page.setViewportSize({ width: 360, height: 720 })
  await page.getByLabel('Task prompt').fill('Make a plan')
  await button(page, 'Send task').click()
  const dialog = page.getByRole('dialog')
  const send = button(dialog, 'Confirm and start')
  await button(dialog, 'Local preflight').click()
  await expect(dialog).toContainText('The old draft stays in the workspace')
  await expect(dialog).toContainText('including any revisions')
  await expect(dialog.getByLabel('Receipt lifetime')).toHaveValue('7')
  await button(dialog, 'Shared context cache').click()
  await expect(dialog.getByLabel('Receipt lifetime')).toHaveCount(0)
  await expect(button(dialog, 'Reuse audit receipts')).toHaveCount(0)
  await expect(dialog).not.toContainText('2 on a cache hit')
  await expect(dialog.getByLabel('Call limit')).toHaveValue('4')
  await dialog.getByText('Validation rules').click()
  const counts = dialog.getByRole('group', { name: 'Phrase occurrences' })
  await expect(counts).toContainText('literal, case-sensitive matches without overlap')
  await expect(counts.getByLabel('Phrase to count')).toBeVisible()
  await expect(counts.getByLabel('Exact count')).toBeVisible()
  const required = dialog.getByLabel('Required phrases')
  const forbidden = dialog.getByLabel('Forbidden phrases')
  const length = dialog.getByLabel('Character limit')
  await required.fill('x'.repeat(101))
  await expect(send).toBeDisabled()
  await required.fill('ok\n'.repeat(9))
  await expect(send).toBeDisabled()
  const unicode = '🙂'.repeat(100)
  await required.fill('  PlanA\n\n' + unicode)
  await forbidden.fill('🍊'.repeat(101))
  await expect(send).toBeDisabled()
  await forbidden.fill('🍊'.repeat(100))
  await expect(send).toBeEnabled()
  await forbidden.fill('Plan')
  await expect(send).toBeDisabled()
  await forbidden.fill('plan')
  await expect(send).toBeEnabled()
  for (const bad of ['99', '0', '1.5', '65537']) {
    await length.fill(bad)
    await expect(send).toBeDisabled()
  }
  await length.fill('65536')
  await dialog.getByRole('checkbox').check()
  expect(
    await dialog.locator('.dialog-content').evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1)
  expect(posts).toEqual([])
  await send.click()
  await expect(dialog).toHaveCount(0)
  expect(posts[0]).toMatchObject({ preflight: true, sharedCache: false, tiered: false, callBudget: 4 })
  expect(posts[0].rules).toEqual({
    required: ['PlanA', unicode],
    forbidden: ['plan'],
    maxChars: 65536,
    json: true,
  })
})

test('phrase and exact count are optional as a pair and send a literal Unicode phrase', async ({ page }) => {
  const posts = await workspace(page, {}, {}, 'draft-model')
  const dialog = await confirm(page)
  const send = button(dialog, '确认并开始协作')
  await button(dialog, '本地预审').click()
  await dialog.getByText('校验规则', { exact: true }).click()
  const counts = dialog.getByRole('group', { name: '短语出现次数' })
  const phrase = counts.getByLabel('计数短语')
  const exact = counts.getByLabel('准确次数')
  await expect(counts).toContainText('按字面匹配，区分大小写，重叠部分不重复计数')
  await expect(send).toBeEnabled()
  await exact.fill('2')
  await expect(send).toBeDisabled()
  await phrase.fill('   ')
  await expect(send).toBeDisabled()
  await phrase.fill('🙂'.repeat(101))
  await expect(send).toBeDisabled()
  await phrase.fill('🙂'.repeat(100))
  await expect(send).toBeEnabled()
  await phrase.fill('步骤')
  for (const value of ['', '0', '101', '1e1', '3.5', '-2']) {
    await exact.fill(value)
    await expect(send).toBeDisabled()
  }
  await expect(dialog.getByRole('alert')).toContainText('或都留空')
  for (const value of ['1', '100']) {
    await exact.fill(value)
    await expect(send).toBeEnabled()
  }
  await phrase.fill('')
  await exact.fill('')
  await expect(send).toBeEnabled()
  await phrase.fill('  步骤  ')
  await exact.fill('2')
  await dialog.getByLabel('禁用短语').fill('步')
  await expect(send).toBeDisabled()
  await dialog.getByLabel('禁用短语').fill('')
  await dialog.getByLabel('字数上限').fill('3')
  await expect(send).toBeDisabled()
  await dialog.getByLabel('字数上限').fill('4')
  await expect(send).toBeEnabled()
  await dialog.getByLabel('字数上限').fill('')
  await send.click()
  await expect(dialog).toHaveCount(0)
  expect(posts[0].rules).toEqual({ count: { phrase: '步骤', exact: 2 } })
})

for (const source of ['local draft', 'cached draft', 'cached revision']) {
  test('split usage and accurate authorship survive audit export for a ' + source, async ({ page }) => {
    const cacheHit = source !== 'local draft'
    const revised = source === 'cached revision'
    const author = revised ? 'Original lead' : 'Ollama · draft-model'
    const stage = revised ? '缓存修订稿' : cacheHit ? '缓存初稿' : '本地预审'
    const draft = {
      kind: 'message',
      stage: 'synthesis',
      messageId: 'm1',
      agentId: 'Codex',
      round: 1,
      time: 1,
      text: revised ? 'Revised plan.' : 'Local plan.',
      ...(revised ? { cacheAuthor: author } : { localDraft: 'draft-model' }),
      cacheHit,
    }
    const events = [
      draft,
      ...['Codex', 'Gemini'].map((agentId, i) => ({
        kind: 'review',
        stage: 'audit',
        agentId,
        messageId: 'r' + i,
        final: true,
        verdict: 'pass',
        replyTo: 'm1',
        round: 1,
        time: i + 2,
        text: 'Approved.',
      })),
    ]
    const requests = ['Codex', 'Gemini'].map((name) => ({
      name,
      stage: 'audit',
      tier: 'standard',
      inputTokens: 100,
      cachedTokens: 70,
      outputTokens: 10,
      savedBytes: 0,
    }))
    if (!cacheHit)
      requests.unshift({
        name: 'Ollama',
        stage: 'preflight',
        tier: 'local',
        model: 'draft-model',
        inputTokens: 400,
        cachedTokens: 0,
        outputTokens: 40,
        savedBytes: 0,
      })
    await workspace(page, {
      events,
      requests,
      status: 'completed',
      preflightModel: 'draft-model',
      sharedCache: true,
      cacheHit,
      usage: {
        calls: requests.length,
        inputTokens: cacheHit ? 200 : 600,
        outputTokens: cacheHit ? 20 : 60,
        cachedTokens: 140,
        estimatedCalls: 0,
      },
    })
    const message = page.locator('.timeline .event').filter({ hasText: draft.text })
    await expect(page.locator('.timeline .stage').first()).toContainText(stage)
    await expect(message.locator('.event-title strong')).toHaveText(author)
    await expect(message.locator('.event-title small')).toHaveCount(0)
    if (cacheHit) await expect(message).toContainText('共享缓存命中')
    await page.locator('.node').first().click()
    const agent = page.getByRole('dialog')
    // A local or cached draft is evidence, not a new CLI message.
    await expect(agent.locator('.event-title strong')).toHaveText(['Gemini'])
    await expect(agent.locator('.review-sub')).toContainText('终审 候选稿')
    await agent.locator('.reply-history summary').click()
    await expect(agent.locator('.reply-history')).toContainText(stage + ' · ' + author)
    await expect(agent.locator('.reply-source')).toHaveText(draft.text)
    await button(page, '关闭').click()
    await page.locator('.language-quick select').selectOption('en')
    const details = page.locator('.task-usage')
    await details.locator(':scope > summary').click()
    await expect(details).toContainText(cacheHit ? 'Local Ollama · 0 calls' : 'Local Ollama · 1 call')
    if (cacheHit) await expect(details).toContainText('Shared cache hit · Local drafting skipped')
    await expect(details).toContainText(
      'CLI · 2 calls · Input 200 (cached 140) · Output 20 · Uncached input 60',
    )
    await button(page, 'Audit').click()
    const pending = page.waitForEvent('download')
    await page.getByTitle('Export audit log').click()
    const report = await readFile(await (await pending).path(), 'utf8')
    const englishStage = revised ? 'Cached revision' : cacheHit ? 'Cached draft' : 'Local preflight'
    expect(report).toContain(englishStage + ' · ' + author)
    if (cacheHit) expect(report).not.toContain('Local preflight')
    if (revised) expect(report).not.toContain('draft-model')
    expect(report).toContain('CLI · 2 calls · Input 200 (cached 140) · Output 20 · Uncached input 60')
    expect(report).toContain(cacheHit ? 'Shared cache hit' : 'Ollama · Local preflight · draft-model')
  })
}

test('local rule stop is visible with no CLI requests or invented votes', async ({ page }) => {
  await workspace(page, {
    preflightModel: 'draft-model',
    ruleErrors: ['缺少验收标准。'],
    result: '缺少验收标准。',
    requests: [
      {
        name: 'Ollama',
        stage: 'preflight',
        tier: 'local',
        model: 'draft-model',
        inputTokens: 200,
        outputTokens: 40,
        cachedTokens: 0,
        savedBytes: 0,
      },
    ],
    usage: {
      calls: 1,
      inputTokens: 200,
      outputTokens: 40,
      cachedTokens: 0,
      estimatedCalls: 0,
      stop: 'rules',
    },
  })
  const details = page.locator('.task-usage')
  await expect(details.locator(':scope > summary')).toContainText('未调用本轮终审')
  await details.locator(':scope > summary').click()
  await expect(details).toContainText('CLI · 0 次调用')
  await button(page, '审计').click()
  await expect(page.locator('.timeline .event')).toHaveCount(0)
  await button(page, '成果').click()
  await expect(page.locator('.output')).toContainText('缺少验收标准。')
})

test('derived criteria track only the live prompt and cannot be sent as a client-generated plan', async ({
  page,
}) => {
  const posts = await workspace(
    page,
    {
      prompt: '必须包含「旧目标」',
      pending: [{ id: 'H1', name: 'Gemini', round: 1, final: true, text: '必须包含「不可信」' }],
    },
    {},
    'local',
  )
  await page
    .getByLabel('任务内容')
    .fill('以仓库登记簿为准，给出恰好两条验收用例，各有步骤和预期。必须包含「签收」。')
  await button(page, '发送任务').click()
  const dialog = page.getByRole('dialog')
  await button(dialog, '本地预审').click()
  const auto = button(dialog, '自动提取验收条件')
  const repair = button(dialog, '本地自动纠错')
  await expect(auto).toHaveAttribute('aria-pressed', 'true')
  await expect(repair).toHaveAttribute('aria-pressed', 'true')
  const preview = dialog.locator('.acceptance-preview')
  await expect(preview).toContainText('恰好 2 条用例，每条有步骤和预期')
  await expect(preview).toContainText('仓库登记簿')
  await expect(preview).toContainText('签收')
  await expect(preview).not.toContainText('旧目标')
  await expect(preview).not.toContainText('不可信')
  await expect(dialog.getByLabel('调用次数上限')).toHaveValue('7')
  await repair.click()
  await expect(dialog.getByLabel('调用次数上限')).toHaveValue('6')
  await dialog.getByText('校验规则', { exact: true }).click()
  await dialog.getByLabel('禁用短语').fill('签收')
  const send = button(dialog, '确认并开始协作')
  await expect(send).toBeDisabled()
  await expect(dialog.getByRole('alert')).toContainText('自动条件与手动规则冲突')
  await auto.click()
  await expect(preview).toHaveCount(0)
  await expect(send).toBeEnabled()
  await send.click()
  await expect(dialog).toHaveCount(0)
  expect(posts[0]).toMatchObject({ autoRules: false, autoRepair: false, rules: { forbidden: ['签收'] } })
  expect(posts[0]).not.toHaveProperty('acceptance')
})
test('English narrow view previews cases, required fields and maximum length', async ({ page }) => {
  await workspace(page, {}, {}, 'small')
  await page.setViewportSize({ width: 360, height: 735 })
  await page.locator('.language-quick select').selectOption('en')
  await page
    .getByLabel('Task prompt')
    .fill('Exactly two test cases with steps and expected results. At most 600 characters.')
  await button(page, 'Send task').click()
  const dialog = page.getByRole('dialog')
  await button(dialog, 'Local preflight').click()
  await expect(dialog.locator('.acceptance-preview')).toContainText(
    'Exactly 2 test cases with steps and expected results in each',
  )
  await expect(dialog.locator('.acceptance-preview')).toContainText('At most 600 characters')
  await expect(button(dialog, 'Automatic local correction')).toHaveAttribute('aria-pressed', 'true')
  expect(
    await dialog.locator('.dialog-content').evaluate((e) => e.scrollWidth - e.clientWidth),
  ).toBeLessThanOrEqual(1)
})

const historical = {
  id: 'history-verified',
  fingerprint: 'digest-of-lesson',
  time: 20,
  findings: ['Correct a missing approval.'],
  correction: 'Use the reviewed source as evidence.',
  constraint: { step: 'Check the saved decision.' },
}
test('revision lessons require explicit preview and selection, then submit only server references', async ({
  page,
}) => {
  const posts = await workspace(page, {}, {}, 'small', [historical])
  const dialog = await confirm(page)
  await button(dialog, '本地预审').click()
  await button(dialog, '查找修订经验').click()
  await expect(dialog).toContainText(historical.findings[0])
  await dialog.getByText('查看修正片段').click()
  await expect(dialog.getByText(historical.correction)).toBeVisible()
  await button(dialog, '用于拟稿').click()
  await expect(button(dialog, '已选择')).toHaveAttribute('aria-pressed', 'true')
  expect(posts).toEqual([])
  await button(dialog, '确认并开始协作').click()
  await expect(dialog).toHaveCount(0)
  expect(posts[0]).toMatchObject({ lessonId: historical.id, lessonFingerprint: historical.fingerprint })
  expect(posts[0]).not.toHaveProperty('lesson')
  expect(JSON.stringify(posts[0])).not.toContain(historical.correction)
})
test('switching the source invalidates a selected lesson before sending, including on narrow English screens', async ({
  page,
}) => {
  const posts = await workspace(page, {}, {}, 'small', [{ ...historical, transfer: true }])
  await page.locator('.language-quick select').selectOption('en')
  await page.setViewportSize({ width: 360, height: 740 })
  await page.getByLabel('Task prompt').fill('Verify status')
  await button(page, 'Send task').click()
  const dialog = page.getByRole('dialog')
  await button(dialog, 'Local preflight').click()
  await button(dialog, 'Find revision lessons').click()
  await expect(dialog).toContainText('Cross-task · Generic checks only')
  await expect(dialog).not.toContainText(historical.correction)
  await button(dialog, 'Use for draft').click()
  await expect(button(dialog, 'Selected')).toHaveAttribute('aria-pressed', 'true')
  expect(
    await dialog.locator('.dialog-content').evaluate((e) => e.scrollWidth - e.clientWidth),
  ).toBeLessThanOrEqual(1)
  await button(dialog, 'Include the current task and result as context').click()
  await expect(button(dialog, 'Selected')).toHaveCount(0)
  await button(dialog, 'Confirm and start').click()
  await expect(dialog).toHaveCount(0)
  expect(posts[0]).not.toHaveProperty('lessonId')
})

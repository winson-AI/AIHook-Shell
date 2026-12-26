import { test, expect } from '@playwright/test'
import { createServer } from 'node:http'

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (error) => {
    throw error
  })
  await page.goto('/')
  await expect(page.getByTitle('打开任务历史')).toBeVisible()
})
const close = (page) => page.getByLabel('关闭', { exact: true }).click()
const click = (page, name) => page.getByRole('button', { name, exact: true }).click()
test('inspect example, change views, replay audits and export', async ({ page }) => {
  await expect(page.locator('.node')).toHaveCount(6)
  await page.locator('.node').first().hover()
  await expect(page.locator('.node.reviewer')).toContainText('Codex')
  await click(page, '列表')
  await expect(page.locator('.list-state').first()).toContainText('审计通过')
  await click(page, '网络')
  await page.locator('.node').first().click()
  await expect(page.getByRole('dialog')).toContainText('Codex 审计')
  await close(page)
  await click(page, '审计')
  await expect(page.locator('.audit-summary')).toContainText('1 次要求修订')
  const auditDownload = page.waitForEvent('download')
  await page.getByTitle('导出审计记录').click()
  expect((await auditDownload).suggestedFilename()).toMatch(/审计.md$/)
  await click(page, '成果')
  await expect(page.locator('.output')).toContainText('从计划到出发')
  const downloadPromise = page.waitForEvent('download')
  await click(page, '导出 Markdown')
  expect((await downloadPromise).suggestedFilename()).toMatch(/\.md$/)
  await click(page, '协作动态')
  await click(page, '回放')
  await expect(page.locator('.network-summary')).toContainText('独立提案')
  await click(page, '结束回放')
  await expect(page.locator('.network-summary')).toContainText('已完成')
})
test('mobile navigation, drawer, USB view, account and tool dialogs', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.getByTitle('打开协作动态').click()
  await click(page, '审计')
  await page.getByTitle('收起记录').click()
  await click(page, '设备')
  await click(page, 'USB 数据线')
  await expect(page.getByRole('dialog')).toContainText('Android')
  await close(page)
  await click(page, '智能体')
  await expect(page.getByRole('dialog')).toContainText('A2A')
  await close(page)
  await click(page, '工具库')
  await click(page, 'MCP 工具')
  await expect(page.getByRole('dialog')).toContainText('Streamable HTTP')
  await close(page)
  await page.getByTitle('录制语音').click()
  await expect(page.getByRole('dialog')).toContainText('开始录音')
  await close(page)
  expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(375)
})
test('demo runs, per-member roles, audit feedback, history, reload and stop', async ({ page }) => {
  await click(page, '新建任务')
  await click(page, '团队编排')
  const focused = page.getByRole('button', { name: '定向讨论', exact: true })
  await expect(focused).toHaveAttribute('aria-pressed', 'false')
  await focused.click()
  await page.getByText('首轮回应安排').click()
  await expect(page.locator('.discussion-picker li').first()).toContainText('Claude Code 回应 Codex')
  await expect(page.locator('.discussion-picker li').last()).toContainText('Hermes 回应 Claude Code')
  await page.getByLabel('Claude Code 分工').fill('产品经理')
  await page.getByLabel('Claude Code 的审计员').selectOption('demo-2')
  await click(page, '应用到下一次协作')
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'spec.md', mimeType: 'text/markdown', buffer: Buffer.from('test') })
  await expect(page.locator('.chips')).toContainText('spec.md')
  await page.getByLabel('任务内容').fill('设计一款 AI 旅行助手')
  await click(page, '发送任务')
  await expect(page.locator('.network-summary')).toContainText('已完成', { timeout: 16000 })
  await expect(page.locator('.timeline .reply-label .adapt')).toHaveCount(12)
  await click(page, '审计')
  await expect(page.locator('.audit-summary')).toContainText('1 次要求修订')
  await click(page, '成果')
  await expect(page.locator('.output')).toContainText('离线演示')
  await page.reload()
  await expect(page.getByTitle('打开任务历史')).toContainText('设计一款 AI 旅行助手')
  await expect(page.locator('.node').first()).toContainText('产品经理')
  await expect(page.locator('.node').first()).toContainText('Gemini')
  await click(page, '团队编排')
  await expect(focused).toHaveAttribute('aria-pressed', 'true')
  await close(page)
  await page.getByLabel('任务内容').fill('中止演示')
  await click(page, '发送任务')
  await page.getByTitle('停止任务').click()
  await expect(page.locator('.network-summary')).toContainText('已停止')
  await click(page, '历史')
  await expect(page.getByRole('dialog')).toContainText('AI 旅行助手设计方案')
  await page.getByTitle('删除 中止演示').click()
  await click(page, '确认删除')
  await expect(page.getByRole('dialog')).not.toBeVisible()
})
test('local model and MCP fixtures through GUI with Skill and explicit approval', async ({ page }) => {
  const calls = []
  const local = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const input = JSON.parse(Buffer.concat(chunks).toString())
    res.setHeader('Content-Type', 'application/json')
    if (req.url === '/mcp') {
      const { id, method } = input
      if (method === 'notifications/initialized') {
        res.writeHead(202)
        res.end()
        return
      }
      const result =
        method === 'initialize'
          ? { protocolVersion: '2025-11-25', capabilities: { tools: {} } }
          : method === 'tools/list'
            ? { tools: [{ name: 'local_weather', description: '测试天气', inputSchema: { type: 'object' } }] }
            : { content: [{ type: 'text', text: '明天有雨' }] }
      return res.end(JSON.stringify({ jsonrpc: '2.0', result, id }))
    }
    const [system, user] = input.messages
    const payload = JSON.parse(user.content)
    calls.push([input.model, system.content, payload])
    const content =
      payload.stage === 'audit'
        ? JSON.stringify({
            verdict: 'pass',
            evidence: payload.candidate.slice(0, 7),
            feedback: '对照任务中提出的雨天场景核验通过。',
          })
        : '行程应当准备雨天备选景点。'
    res.end(JSON.stringify({ choices: [{ message: { content } }] }))
  })
  await new Promise((resolve) => local.listen(0, '127.0.0.1', resolve))
  try {
    const url = 'http://127.0.0.1:' + local.address().port
    await click(page, '智能体')
    for (const name of ['Alpha', 'Beta']) {
      await page.locator('.preset-grid').getByText('OpenAI', { exact: true }).click()
      await page.getByLabel('连接名称').fill(name)
      await page.getByLabel('API 基础地址').fill(url + '/v1')
      await page.getByLabel('模型 ID').fill(name)
      await click(page, '保存连接')
    }
    await page.locator('.preset-grid').getByText('MCP', { exact: true }).click()
    await page.getByLabel('Streamable HTTP 接口').fill(url + '/mcp')
    await click(page, '保存连接')
    await click(page, '配置实时团队')
    await expect(page.getByRole('button', { name: '全员讨论', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await click(page, '应用到下一次协作')
    await click(page, '工具库')
    await click(page, '添加技能')
    await page.getByLabel('技能名称').fill('旅行规划')
    await page.getByLabel('技能说明').fill('优先考虑天气和通勤')
    await click(page, '保存技能')
    await expect(page.getByRole('dialog')).toContainText('旅行规划')
    await click(page, 'MCP 工具')
    await click(page, '获取工具')
    await expect(page.getByText('执行工具')).toBeDisabled()
    await page.getByRole('checkbox').check()
    await click(page, '执行工具')
    await click(page, '附加到任务')
    await page.getByLabel('任务内容').fill('设计周末行程')
    await click(page, '发送任务')
    await expect(page.getByRole('dialog')).toContainText('确认实时协作')
    await click(page, '完整审计')
    expect(calls).toHaveLength(0)
    await click(page, '确认并开始协作')
    await expect(page.locator('.network-summary')).toContainText('已完成')
    await click(page, '成果')
    await expect(page.locator('.output')).toContainText('雨天备选景点')
    expect(calls.length).toBe(9)
    expect(
      calls.every(
        ([, sys, input]) =>
          sys.includes('优先考虑天气和通勤') && input.task.attachments[0].text.includes('明天有雨'),
      ),
    ).toBeTruthy()
    // These fixtures deliberately return ordinary prose. In focused mode
    // they must fail locally, without fabricating a review or merging.
    await click(page, '团队编排')
    await click(page, '定向讨论')
    await click(page, '应用到下一次协作')
    await page.getByTitle('设置审计上限').click()
    await click(page, '1 轮')
    await page.getByLabel('任务内容').fill('核对是否有采纳依据')
    await click(page, '发送任务')
    await expect(page.getByRole('dialog')).toContainText('定向讨论')
    await click(page, '完整审计')
    expect(calls.length).toBe(9)
    await click(page, '确认并开始协作')
    await expect(page.locator('.network-summary')).toContainText('待复核')
    await click(page, '审计')
    await expect(page.locator('.timeline .event-title strong')).toHaveText(['本地校验', '本地校验'])
    expect(calls.slice(9).map(([, , p]) => p.stage)).toEqual(['brainstorm', 'brainstorm', 'debate', 'debate'])

    // On the same local fixtures the two proposals match exactly. Adaptive
    // review can skip synthesis, but the final pair must still fit together.
    await click(page, '旅行规划') // Only plain-text tasks are eligible for review-only runs.
    await page.getByLabel('任务内容').fill('设计周末行程')
    await click(page, '发送任务')
    await page.getByLabel('调用次数上限').fill('3')
    await click(page, '确认并开始协作')
    await expect(page.locator('.task-usage > summary')).toContainText('调用次数不足')
    await expect(page.locator('.task-usage > summary')).toContainText('2 / 3 次调用')
    expect(calls.slice(13).map(([, , p]) => p.stage)).toEqual(['brainstorm', 'brainstorm'])
    await click(page, '审计')
    await click(page, '复核原稿')
    await click(page, '确认并复核原稿')
    await expect(page.locator('.network-summary')).toContainText('已完成')
    await expect(page.locator('.task-usage > summary')).toContainText('2 / 2 次调用')
    await expect(page.locator('.audit-summary')).toContainText('合并稿终审通过 2 / 2')
    expect(calls.slice(15).map(([, , p]) => p.stage)).toEqual(['audit', 'audit'])
  } finally {
    local.closeAllConnections()
    local.close()
  }
})

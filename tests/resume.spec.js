import { readFile } from 'node:fs/promises'
import { test, expect } from '@playwright/test'

const button = (page, name) => page.getByRole('button', { name, exact: true })
const now = Date.UTC(2026, 11, 26, 9)
const usage = { calls: 2, inputTokens: 1300, cachedTokens: 770, outputTokens: 80, estimatedCalls: 1 }

async function pausedTask(page, retryAt) {
  const posts = []
  const task = {
    mode: 'live',
    id: 'paused-task',
    title: '限流恢复测试',
    prompt: '旧任务',
    status: 'failed',
    error: 'Gemini 请求过于频繁，请稍后再试',
    result: '',
    maxRounds: 2,
    createdAt: now,
    files: [],
    skills: [],
    participants: [],
    events: [],
    usage,
    callBudget: 8,
    tokenBudget: 100000,
    compactCli: true,
    auditMode: 'adaptive',
    resume: { failed: ['Gemini'], saved: 1, retryAt },
    requests: [
      {
        name: 'Codex',
        stage: 'synthesis',
        inputTokens: 1200,
        cachedTokens: 770,
        outputTokens: 80,
        estimated: false,
        reused: true,
        savedBytes: 3000,
        failed: false,
      },
      {
        name: 'Gemini',
        stage: 'audit',
        inputTokens: 100,
        cachedTokens: 0,
        outputTokens: 0,
        estimated: true,
        reused: false,
        savedBytes: 0,
        failed: true,
      },
    ],
  }
  await page.route('**/api/**', (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (request.method() === 'POST') posts.push({ path, body: request.postDataJSON() })
    if (path === '/api/resume') {
      task.status = 'completed'
      delete task.resume
      delete task.error
      task.usage = { ...usage, calls: 3, inputTokens: 2300, outputTokens: 160 }
      return route.fulfill({ json: { id: task.id } })
    }
    if (path !== '/api/state') return route.abort()
    return route.fulfill({
      json: { task, history: [task], skills: [], endpoints: [], session: { active: false } },
    })
  })
  await page.goto('/')
  await expect(page.getByTitle('打开任务历史')).toContainText(task.title)
  return { posts, task }
}

test('rate-limit recovery requires manual confirmation and preserves the task, usage and next draft', async ({
  page,
}) => {
  await page.clock.install({ time: now })
  const { posts } = await pausedTask(page, now + 60000)
  await page.getByLabel('任务内容').fill('不要提交的草稿')
  const notice = page.locator('.retry-notice')
  await expect(notice).toContainText('已保留 1 份响应')
  await expect(notice).toContainText('待重试 · Gemini')
  await expect(notice).toContainText('2 / 8 次调用 · ≈1,380 / 100,000 tokens')
  await button(page, '恢复任务').click()
  const dialog = page.getByRole('dialog')
  const retry = button(dialog, '确认重试')
  await expect(dialog).toContainText('30 分钟')
  await expect(dialog).toContainText('可重试时间')
  await expect(retry).toBeDisabled()
  await page.clock.fastForward(61000)
  await expect(retry).toBeEnabled()
  await button(dialog, '关闭').click()
  await button(page, '恢复任务').click()
  expect(posts).toEqual([])
  await retry.click()
  await expect(dialog).toHaveCount(0)
  await expect(notice).toHaveCount(0)
  await expect(page.getByTitle('打开任务历史')).toContainText('限流恢复测试')
  await expect(page.getByLabel('任务内容')).toHaveValue('不要提交的草稿')
  await expect(page.locator('.task-usage')).toContainText('3 / 8 次调用 · ≈2,460 / 100,000 tokens')
  expect(posts).toEqual([{ path: '/api/resume', body: { id: 'paused-task' } }])
})

test('English narrow view distinguishes bytes from tokens and hides expired retry sessions', async ({
  page,
}) => {
  const { posts, task } = await pausedTask(page)
  await page.locator('.language-quick select').selectOption('en')
  await page.setViewportSize({ width: 360, height: 760 })
  await expect(button(page, 'Resume task')).toBeVisible()
  await page.getByTitle('Open activity').click()
  await button(page, 'Audit').click()
  const details = page.locator('.task-usage')
  await details.locator(':scope > summary').click()
  await expect(details).toContainText('3,000 fewer bytes sent')
  await expect(details).toContainText('Context reused 1 time')
  await expect(details).toContainText('Compact CLI context')
  await details.locator('.request-usage summary').click()
  await expect(details.locator('.request-usage li').first()).toContainText(
    'Codex · Synthesis · Reused · Input 1,200 (cached 770) · Output 80',
  )
  await expect(details.locator('.request-usage li').last()).toContainText(
    'Gemini · Peer review · Failed · Estimated',
  )
  expect(await details.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  const download = page.waitForEvent('download')
  await page.getByTitle('Export audit log').click()
  const report = await readFile(await (await download).path(), 'utf8')
  expect(report).toContain('3,000 fewer bytes sent')
  expect(report).toContain('Gemini · Peer review · Failed · Estimated')
  await button(page, 'Review retry details').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('1 response saved')
  await expect(dialog).toContainText('To retry · Gemini')
  await expect(button(dialog, 'Confirm retry')).toBeEnabled()
  delete task.resume
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(button(dialog, 'Confirm retry')).toHaveCount(0)
  await expect(dialog).toContainText('Recovery is no longer available')
  await button(dialog, 'Close').click()
  await expect(button(page, 'Review retry details')).toHaveCount(0)
  await expect(button(page, 'Resume task')).toHaveCount(0)
  expect(posts).toEqual([])
})

test('a restart during confirmation refreshes an expired checkpoint without sending a second request', async ({
  page,
}) => {
  const { task } = await pausedTask(page)
  let attempts = 0
  await page.route('**/api/resume', (route) => {
    attempts++
    delete task.resume
    return route.fulfill({ status: 400, json: { error: '断点已失效，请重新发起任务' } })
  })
  await button(page, '恢复任务').click()
  await button(page, '确认重试').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('alert')).toContainText('断点已失效')
  await expect(button(dialog, '确认重试')).toHaveCount(0)
  await button(dialog, '关闭').click()
  await expect(button(page, '恢复任务')).toHaveCount(0)
  expect(attempts).toBe(1)
})

test('persistent CLI recovery restores a pending connection only with explicit confirmation after restart', async ({
  page,
}) => {
  const { task, posts } = await pausedTask(page)
  task.resume.persistent = true
  await page.reload()
  await button(page, '恢复任务').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('以明文保存在本机')
  await expect(dialog).not.toContainText('30 分钟')
  await expect(dialog).not.toContainText('重启本地服务会清除')
  await button(dialog, '关闭').click()
  task.resume.restarted = true
  task.participants = ['Codex', 'Gemini'].map((name, i) => ({
    id: name,
    name,
    role: 'Reviewer',
    auditorName: i ? 'Codex' : 'Gemini',
    auditorId: i ? 'Codex' : 'Gemini',
  }))
  await page.reload()
  await expect(page.locator('.retry-notice')).toContainText('待补发 · Gemini')
  await button(page, '恢复任务').click()
  await expect(dialog).toContainText('核对本机 CLI 登录账号')
  await expect(dialog).toContainText('将还原的连接 · Codex、Gemini')
  await expect(dialog).toContainText('按原模型绑定自动还原连接')
  await expect(dialog).toContainText('仅补发失败或未完成的请求')
  await expect(dialog).toContainText('计入原任务预算')
  await expect(dialog).not.toContainText('30 分钟')
  expect(posts).toEqual([])
  await button(dialog, '确认恢复').click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('.retry-notice')).toHaveCount(0)
  expect(posts).toEqual([{ path: '/api/resume', body: { id: 'paused-task' } }])
})

test('a restart between stages continues at the next step without inventing failed agents', async ({
  page,
}) => {
  const { task, posts } = await pausedTask(page)
  task.resume = { persistent: true, restarted: true, saved: 2, failed: [] }
  task.error = 'Interrupted'
  await page.locator('.language-quick select').selectOption('en')
  await page.reload()
  await page.setViewportSize({ width: 360, height: 720 })
  await expect(page.locator('.retry-notice')).toContainText('Continue from the next step')
  await button(page, 'Resume task').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('2 responses saved')
  await expect(dialog).toContainText('Check the accounts')
  await expect(dialog).toContainText('original CLI connections')
  await expect(dialog).toContainText('plain-text checkpoint')
  await expect(dialog).not.toContainText('30 minutes')
  await expect(dialog).not.toContainText('To retry')
  await expect(button(dialog, 'Confirm recovery')).toBeEnabled()
  expect(
    await dialog.locator('.dialog-content').evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1)
  expect(posts).toEqual([])
})

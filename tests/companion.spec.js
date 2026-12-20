import { expect, test as base } from '@playwright/test'
import { createDevices } from '../server/devices.mjs'

const test = base.extend({
  share: async ({}, use) => {
    const notes = []
    const snapshot = {
      title: '审计通过 · Keep my title',
      stage: 'audit',
      status: 'running',
      mode: 'demo',
      progress: 70,
      events: [
        { agent: 'AIHook', text: '开始协作' },
        { agent: '审计通过', text: '审计需修订' },
        { agent: 'Codex', text: '修订提案通过' },
        { agent: '手动输入', text: '审计通过以后请保持原文 <b>' },
      ],
    }
    const host = createDevices(
      { getSnapshot: () => snapshot, onFeedback: (text) => notes.push(text) },
      { getAddress: () => '127.0.0.1' },
    )
    try {
      const { url } = await host.start({ transport: 'lan' })
      await use({ url, snapshot, notes, host })
    } finally {
      await host.stop()
    }
  },
})

async function changeSystem(page, value) {
  await page.evaluate((language) => {
    Object.defineProperty(navigator, 'language', { configurable: true, value: language })
    window.dispatchEvent(new Event('languagechange'))
  }, value)
}

test.describe('local progress sharing', () => {
  test.use({ locale: 'en-GB', viewport: { width: 320, height: 740 } })

  test('relocalizes only built-in text and preserves the live session, event order and draft', async ({
    page,
    share,
  }) => {
    const response = await page.goto(share.url)
    expect(response.headers()['content-security-policy']).toContain("default-src 'none'")
    const picker = page.getByRole('combobox')
    const rows = page.locator('#events li')
    const message = page.locator('#message')
    await expect(page).toHaveTitle('AIHook · Task progress')
    await expect(picker).toHaveValue('system')
    await expect(page.locator('html')).toHaveAttribute('lang', 'en-US')
    await expect(page.locator('#live')).toHaveText('Connected')
    await expect(page.locator('#time')).toContainText('15 minutes')
    await expect(page.locator('#state')).toHaveText('Demo · In progress')
    await expect(page.getByRole('progressbar', { name: 'Task progress' })).toHaveAttribute('value', '70')
    await expect(rows.nth(0)).toHaveText('手动输入审计通过以后请保持原文 <b>')
    await expect(rows.nth(1)).toHaveText('CodexProposal revision · Passed')
    await expect(rows.nth(2)).toHaveText('审计通过Audit · Needs revision')
    await expect(rows.nth(3)).toHaveText('AIHookCollaboration started')
    await message.fill('审计通过 · keep this note')
    await picker.selectOption('zh')
    await expect(page.locator('#live')).toHaveText('已连接')
    await expect(page.locator('#title')).toHaveText(share.snapshot.title)
    await expect(page.locator('#stage')).toHaveText('交叉审计')
    await expect(rows.nth(1)).toHaveText('Codex修订提案通过')
    await expect(message).toHaveValue('审计通过 · keep this note')
    await expect(page.locator('#time')).toContainText('15 分钟')
    expect(share.host.state().clients).toBe(1)
    await page.getByRole('button', { name: '发送留言' }).click()
    await expect(page.locator('#notice')).toHaveText('留言已发送')
    expect(share.notes).toEqual(['审计通过 · keep this note'])
    await picker.selectOption('en')
    await expect(page.locator('#notice')).toHaveText('Message sent')
    await expect(rows.nth(2)).toHaveText('审计通过Audit · Needs revision')
    expect(await page.evaluate(() => ({ ...localStorage }))).toEqual({ 'aihook.language': 'en' })
    await page.reload()
    await expect(picker).toHaveValue('en')
    await changeSystem(page, 'zh-Hant')
    await expect(page.locator('html')).toHaveAttribute('lang', 'en-US')
    await picker.selectOption('system')
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN')
    await changeSystem(page, 'ko-KR')
    await expect(page.locator('html')).toHaveAttribute('lang', 'en-US')
    for (const width of [240, 320, 414]) {
      await page.setViewportSize({ width, height: 740 })
      expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(width)
    }
  })

  test('changing language does not restart the sharing deadline', async ({ page, share }) => {
    const now = new Date()
    await page.clock.install({ time: now })
    await page.clock.pauseAt(new Date(now.getTime() + 1000))
    await page.goto(share.url)
    await expect(page.locator('#time')).toContainText('15 minutes')
    await page.clock.setFixedTime(new Date(now.getTime() + 70_000))
    await page.getByRole('combobox').selectOption('zh')
    await expect(page.locator('#time')).toContainText('14 分钟')
    await page.getByRole('combobox').selectOption('en')
    await expect(page.locator('#time')).toContainText('14 minutes')
    expect(share.host.state().clients).toBe(1)
  })

  test('denied storage and unauthenticated links still allow a language choice', async ({ page, share }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get() { throw new DOMException('Storage unavailable', 'SecurityError') },
      })
    })
    await page.goto(new URL(share.url).origin)
    await expect(page.locator('#live')).toHaveText('Disconnected')
    await expect(page.locator('#title')).toHaveText('Sharing ended')
    await page.getByRole('combobox').selectOption('zh')
    await expect(page.locator('#time')).toHaveText('请从桌面端重新配对')
    await expect(page.locator('form')).toBeHidden()
    await expect(page.locator('body')).not.toContainText(share.snapshot.title)
    expect(share.host.state().clients).toBe(0)
  })
})

test.describe('Chinese progress sharing', () => {
  test.use({ locale: 'zh-TW' })

  test('renders all desktop stages and verdicts while preserving nonstandard event text', async ({
    page,
    share,
  }) => {
    const stages = [
      ['开始协作', 'Collaboration started'],
      ['独立提案', 'Independent proposal'],
      ['交叉讨论', 'Cross-review'],
      ['审计', 'Audit'],
      ['修订提案', 'Proposal revision'],
      ['合并方案', 'Synthesis'],
      ['汇总完成', 'Summary complete'],
    ]
    const now = new Date()
    await page.clock.install({ time: now })
    await page.clock.pauseAt(new Date(now.getTime() + 1000))
    await page.goto(share.url)
    await expect(page.locator('#live')).toHaveText('已连接')
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN')
    await page.getByRole('combobox', { name: '语言' }).selectOption('en')
    for (const [source, translated] of stages) {
      share.snapshot.events = ['', '通过', '需修订', '通过💡'].map((suffix) => ({
        agent: 'A',
        text: source + suffix,
      }))
      await page.clock.fastForward(2500)
      await expect(page.locator('#events li')).toHaveText([
        'A' + source + '通过💡',
        'A' + translated + ' · Needs revision',
        'A' + translated + ' · Passed',
        'A' + translated,
      ])
    }
  })
})

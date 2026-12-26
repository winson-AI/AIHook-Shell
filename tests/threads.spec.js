import { readFile } from 'node:fs/promises'
import { test, expect } from '@playwright/test'

async function openExample(page) {
  await page.goto('/')
  await page.getByTitle('打开任务历史').click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /内置示例/ })
    .click()
}

test('a focused reply links the proposal, objection, review and correction in the built-in task', async ({
  page,
}) => {
  await openExample(page)
  const reply = page.locator('.timeline .event').filter({ hasText: '提出异议' })
  await expect(reply.locator('strong')).toHaveText('Gemini')
  await expect(reply.locator('.reply-label')).toContainText('DeepSeek')
  await reply.locator('.event-link').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.locator('.reply-evidence blockquote').first()).toContainText(
    '建议用行程采纳率衡量规划质量',
  )
  await expect(dialog.locator('.reply-evidence p').first()).toContainText('单看采纳率无法判断体验')
  const history = dialog.locator('.reply-history')
  await history.locator('summary').click()
  await expect(history).toContainText('本人上一稿')
  await expect(history.locator('.reply-source')).toHaveText([
    /我会把地图和时间轴放在同一屏/,
    /建议用行程采纳率/,
    /缺少用户拒绝定位权限/,
    /拒绝定位后直接进入城市搜索/,
    /已补充拒绝定位后手动选择出发点/,
  ])
  await expect(history).not.toContainText('跨城市调度')
  await dialog.getByLabel('关闭', { exact: true }).click()
  await page.getByRole('button', { name: '审计', exact: true }).click()
  await expect(page.locator('.audit-summary')).toContainText('合并稿终审通过 6 / 6')
  await page.locator('.event-link').filter({ hasText: '手动选址路径已补齐' }).click()
  await dialog.locator('.reply-history summary').click()
  await expect(dialog.locator('.reply-source')).toContainText('AI 旅行助手 · 首版方案')
})

test('English reply details fit a narrow screen and the audit export identifies the exact sources', async ({
  page,
}) => {
  await openExample(page)
  await page.locator('.language-quick select').selectOption('en')
  await page.setViewportSize({ width: 360, height: 800 })
  await page.getByTitle('Open activity').click()
  await page.locator('.timeline .event').filter({ hasText: 'Challenge' }).locator('.event-link').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByText('View sources and replies', { exact: false }).click()
  await expect(dialog.locator('.reply-history')).toContainText('Addressing review')
  const content = dialog.locator('.dialog-content')
  expect(await content.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await dialog.getByLabel('Close', { exact: true }).click()
  await page.getByRole('button', { name: 'Audit', exact: true }).click()
  const pending = page.waitForEvent('download')
  await page.getByTitle('Export audit log').click()
  const report = await readFile(await (await pending).path(), 'utf8')
  expect(report).toContain('Gemini · Challenge')
  expect(report).toContain('**Reason** Travelers may repeatedly change a saved plan')
  expect(report).toContain('DeepSeek → Gemini · Revise')
  expect(report).toContain('Previous draft #')
  const proposal = report.match(/^## #(\d+) · .*Proposals · DeepSeek ·/m)
  expect(proposal).toBeTruthy()
  expect(report).toContain('Source #' + proposal[1] + '\n\n> Measure how often travelers save')
  const merged = report.match(/^## #(\d+) · .*Synthesis · Claude Code ·/m)
  expect(merged).toBeTruthy()
  expect(report.split('Source #' + merged[1] + '\n')).toHaveLength(7)
})

test('the assignment preview and English option labels fit on narrow phones', async ({ page }) => {
  await openExample(page)
  await page.locator('.language-quick select').selectOption('en')
  await page.setViewportSize({ width: 360, height: 800 })
  await page.getByRole('button', { name: 'Team', exact: true }).click()
  await page.getByRole('button', { name: 'Focused discussion', exact: true }).click()
  await page.locator('.discussion-picker summary').click()
  await expect(page.locator('.discussion-picker li')).toHaveCount(6)
  for (const width of [320, 360, 412]) {
    await page.setViewportSize({ width, height: 800 })
    for (const el of await page.locator('.dialog-content, .discussion-picker button b').all())
      expect(await el.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1)
  }
})

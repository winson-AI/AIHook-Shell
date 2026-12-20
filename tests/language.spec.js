import { test, expect } from '@playwright/test'

const picker = (page) => page.locator('.language-quick select')
const checkLang = (page, lang) => expect(page.locator('html')).toHaveAttribute('lang', lang)
test.describe('English browser', () => {
  test.use({ locale: 'en-US' })
  test('initial locale, settings, draft, cross-tab sync, reload and system fallback', async ({
    page,
    context,
  }) => {
    await page.goto('/')
    await checkLang(page, 'en-US')
    await expect(picker(page)).toHaveValue('system')
    await expect(page.locator('.task-title')).toContainText('AI travel assistant')
    await page.getByLabel('Task prompt').fill('中文 draft · Do not translate')
    const second = await context.newPage()
    await second.goto('/')
    await checkLang(second, 'en-US')
    await page.getByTitle('Settings', { exact: true }).click()
    const settings = page.getByRole('dialog')
    await settings.getByRole('combobox').selectOption('zh')
    await expect(settings).toContainText('工作台设置')
    await checkLang(second, 'zh-CN')
    await settings.getByLabel('关闭').click()
    await expect(page.getByLabel('任务内容')).toHaveValue('中文 draft · Do not translate')
    await page.reload()
    await expect(picker(page)).toHaveValue('zh')
    await checkLang(page, 'zh-CN')
    await picker(page).selectOption('system')
    await checkLang(page, 'en-US')
    await expect(page.getByRole('button', { name: 'Replay', exact: true })).toBeVisible()
    await expect(picker(second)).toHaveValue('system')
    await second.close()
  })
  test('English sample, reviewer labels, result and narrow layout', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: 'Audit', exact: true }).click()
    await expect(page.locator('.audit-summary')).toContainText('1 requested changes')
    await page.getByRole('button', { name: 'Result', exact: true }).click()
    await expect(page.locator('.output')).toContainText('From planning to departure')
    await picker(page).selectOption('zh')
    await expect(page.locator('.output')).toContainText('从计划到出发')
    for (const width of [320, 375, 414, 768, 1280]) {
      await page.setViewportSize({ width, height: 812 })
      for (const lang of ['zh', 'en']) {
        await picker(page).selectOption(lang)
        expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(width)
        if (width < 980) {
          const focus = await page.locator('.focus-button').boundingBox()
          const feed = await page.locator('.open-feed').boundingBox()
          expect(focus.x + focus.width).toBeLessThanOrEqual(feed.x)
        }
        expect(
          await page.locator('.new-task').evaluate((el) => el.getBoundingClientRect().right),
        ).toBeLessThanOrEqual(width)
      }
    }
  })
})
test('Chinese browser respects an explicit override and follows system changes only in automatic mode', async ({
  page,
}) => {
  await page.goto('/')
  await checkLang(page, 'zh-CN')
  await picker(page).selectOption('en')
  await page.reload()
  await checkLang(page, 'en-US')
  await page.evaluate(() => window.dispatchEvent(new Event('languagechange')))
  await checkLang(page, 'en-US')
  await picker(page).selectOption('system')
  await checkLang(page, 'zh-CN')
  for (const [locale, expected] of [
    ['de-DE', 'en-US'],
    ['zh-TW', 'zh-CN'],
  ]) {
    await page.evaluate((value) => {
      Object.defineProperty(navigator, 'language', { configurable: true, value })
      window.dispatchEvent(new Event('languagechange'))
    }, locale)
    await checkLang(page, expected)
  }
})

test('a submitted English demo keeps its language as the workbench changes', async ({ page }) => {
  await page.goto('/')
  await picker(page).selectOption('en')
  await page.getByTitle('New task', { exact: true }).click()
  const prompt = 'Plan a travel itinerary for 北京'
  await page.getByLabel('Task prompt').fill(prompt)
  const created = page.waitForResponse(
    (res) => res.url().endsWith('/api/tasks') && res.request().method() === 'POST',
  )
  await page.getByTitle('Send task (Enter)').click()
  const { id } = await (await created).json()
  await expect(page.locator('.network-summary')).toContainText('Proposals')
  await picker(page).selectOption('zh')
  await expect(page.locator('.network-summary')).toContainText('已完成', { timeout: 16000 })
  await page.getByRole('button', { name: '成果', exact: true }).click()
  await expect(page.locator('.output')).toContainText('Offline demo')
  await expect(page.locator('.output')).toContainText(prompt)
  await picker(page).selectOption('en')
  await expect(page.locator('.output')).toContainText('Flexible itinerary')
  // The browser suite shares a temporary server. Remove only this test's task.
  const result = await page.request.post('/api/delete', { headers: { 'X-AIHook': '1' }, data: { id } })
  expect(result.ok()).toBeTruthy()
})

import { test, expect } from '@playwright/test'
const open = async (page) => {
  await page.goto('/')
  await page.getByRole('button', { name: '工作流程', exact: true }).click()
  return page.getByRole('dialog')
}
test('workflow shows team roles, all reviewers, original diagram and localized labels', async ({ page }) => {
  const dialog = await open(page)
  await expect(dialog.locator('.wf-agents>div:not(.wf-columns)')).toHaveCount(6)
  await expect(dialog.locator('.wf-track')).toContainText('6/6')
  await expect(dialog.locator('.wf-loop')).toContainText('经验闭环')
  await dialog.locator('select').selectOption('en')
  await expect(dialog.locator('.wf-track')).toContainText('Cross-review')
  await dialog.getByText('Overview', { exact: true }).click()
  await expect(dialog.locator('.wf-map')).toHaveJSProperty('complete', true)
  await expect.poll(() => dialog.locator('.wf-map').evaluate((e) => e.naturalWidth)).toBeGreaterThan(0)
  await dialog.locator('select').selectOption('zh')
  await expect(dialog.locator('.wf-map')).toHaveAttribute('alt', /经验闭环/)
  await page.setViewportSize({ width: 360, height: 800 })
  await dialog.locator('.segments button').first().click()
  expect(
    await dialog.locator('.dialog-content').evaluate((e) => e.scrollWidth - e.clientWidth),
  ).toBeLessThanOrEqual(1)
})
test('configured routes, live correction, incomplete counters and mobile review', async ({ page }) => {
  const job = {
    id: 'flow',
    phase: 'ready',
    goal: 'verify',
    context: 'test',
    tests: ['a'],
    ui: [],
    checks: [],
    usage: [],
    routing: {
      ollama: 'qwen4:latest',
      codex: 'model-a',
      gemini: 'gemini-test',
      editor: 'codex',
      auditor: 'gemini',
      alwaysAudit: false,
    },
    options: {
      ollama: ['qwen4:latest', 'gemma4:latest'],
      codex: ['model-a', 'model-b'],
      gemini: ['gemini-test'],
    },
  }
  let choice
  await page.route('**/api/state*', (r) =>
    r.fulfill({
      json: {
        task: null,
        session: { active: false },
        history: [],
        skills: [],
        endpoints: [],
        engineeringEnabled: true,
      },
    }),
  )
  await page.route('**/api/engineering', async (r) => {
    if (r.request().method() === 'POST') {
      choice = r.request().postDataJSON().routing
      Object.assign(job, {
        phase: 'repair',
        routing: choice,
        usage: [
          { provider: 'ollama', inputTokens: 20, outputTokens: 30 },
          { provider: 'gemini', stage: 'synthesis', unreported: true },
        ],
      })
    }
    await r.fulfill({ json: job })
  })
  const d = await open(page)
  await d.getByLabel('修改补丁').selectOption('gemini')
  await d.getByLabel('本地拟稿与预审').selectOption('gemma4:latest')
  await d.getByLabel(/Codex · 审计/).selectOption('model-b')
  await d.getByText('发送选定代码并生成补丁').click()
  await expect(d.locator('[aria-current=step]')).toContainText('自动纠错')
  expect(choice).toMatchObject({
    editor: 'gemini',
    auditor: 'codex',
    ollama: 'gemma4:latest',
    codex: 'model-b',
  })
  await expect(d.locator('.wf-local strong')).toHaveText('50')
  await expect(d.locator('.wf-cloud')).toContainText('部分用量未回报')
  Object.assign(job, {
    phase: 'approval',
    originalReview: { reason: 'missing', verdict: 'revise' },
    review: { verdict: 'pass', reason: 'ok' },
    corrections: [{ before: 'old', after: 'new' }],
    audit: true,
  })
  await expect(d.locator('.wf-loop')).toContainText('1 处替换')
  await expect(d.locator('.wf-track li').last()).toContainText('Codex')
  await d.locator('.language-quick select').selectOption('en')
  await expect(d.locator('.wf-track')).toContainText('Auto-fix')
  await page.setViewportSize({ width: 375, height: 800 })
  expect(
    await d.locator('.dialog-content').evaluate((e) => e.scrollWidth - e.clientWidth),
  ).toBeLessThanOrEqual(1)
})

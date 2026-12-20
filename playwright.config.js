import { defineConfig } from '@playwright/test'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
export default defineConfig({
  testDir: 'tests',
  workers: 1,
  timeout: 30000,
  reporter: 'line',
  use: {
    locale: 'zh-CN',
    baseURL: 'http://127.0.0.1:4388',
    channel: process.env.PW_CHANNEL || 'chrome',
    reducedMotion: 'reduce',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'node server/start.mjs',
    url: 'http://127.0.0.1:4388',
    reuseExistingServer: false,
    env: { PORT: '4388', AIHOOK_DATA: join(tmpdir(), 'aihook-playwright-' + randomUUID()) },
  },
})

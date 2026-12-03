import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  timeout: 90_000,
  retries: 0,
  workers: 1,
  use: {
    baseURL: process.env.PAIRPREP_WEB_ORIGIN ?? 'http://127.0.0.1:3000',
    channel: process.env.PAIRPREP_BROWSER_CHANNEL || 'chrome',
    trace: 'retain-on-failure',
  },
})

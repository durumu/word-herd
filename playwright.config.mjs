import { defineConfig, devices } from '@playwright/test'

const baseURL = 'http://127.0.0.1:8792'
export default defineConfig({
  testDir: 'e2e',
  use: {
    ...devices['iPhone 13'],
    browserName: 'chromium',
    channel: process.env.PLAYWRIGHT_CHANNEL,
    viewport: { width: 390, height: 664 },
    baseURL,
  },
  webServer: {
    command: 'npm run dev -- --ip 127.0.0.1 --port 8792 --persist-to .wrangler/e2e',
    url: baseURL + '/wordherd',
    env: { WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true' },
  },
})

import { defineConfig } from '@playwright/test'

// Use a separate test server. Never inherit a real stream ID or existing development session.
const baseURL = 'http://127.0.0.1:5197'
export default defineConfig({
  testDir: './e2e',
  testMatch: '**/audience.spec.ts',
  workers: 1,
  use: {baseURL, browserName:'chromium', serviceWorkers:'block'},
  webServer: {
    command:'npm run dev -- --host 127.0.0.1 --port 5197 --strictPort',
    url:baseURL,
    env:{VITE_GA4_MEASUREMENT_ID:'G-TEST123456',VITE_SENTRY_DSN:''},
    reuseExistingServer:false,
  },
})

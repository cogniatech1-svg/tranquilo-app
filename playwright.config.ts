import { defineConfig } from '@playwright/test'

const port = 3210

export default defineConfig({
  testDir: './e2e',
  outputDir: './node_modules/.cache/playwright',
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    browserName: 'chromium',
    locale: 'es-CO',
    timezoneId: 'America/Bogota',
    viewport: { width: 430, height: 932 },
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `npm run build && npm run start -- --hostname 127.0.0.1 --port ${port}`,
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      NEXT_TELEMETRY_DISABLED: '1',
      NEXT_PUBLIC_SUPABASE_URL: 'https://tranquilo.invalid',
      NEXT_PUBLIC_SUPABASE_ANON_KEY: 'valor-ficticio',
    },
  },
})

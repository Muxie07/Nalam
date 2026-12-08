import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env.PLAYWRIGHT_PORT ?? 4174);
const baseURL = `http://127.0.0.1:${port}`;

const dashboardServer = (serverPort: number, env: Record<string, string>) => ({
  command: `npm run dev -- --port ${serverPort} --strictPort`,
  url: `http://127.0.0.1:${serverPort}`,
  env: {
    ...(process.env as Record<string, string>),
    // Set explicitly so a developer's .env.local cannot turn phone calling on during tests.
    VITE_TELEPHONY_ENABLED: 'false',
    VITE_GEMINI_VOICE_TEST: 'false',
    ...env,
  },
  reuseExistingServer: false,
  timeout: 30_000,
});

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  reporter: 'list',
  use: {
    ...devices['Desktop Chrome'],
    baseURL,
    trace: 'retain-on-failure',
  },
  webServer: [
    dashboardServer(port, {
      VITE_MOCK_MODE: 'true',
      // The voice demo test runs its own relay on a separate port from `web-voice:server`.
      VITE_WEB_VOICE_URL: 'ws://127.0.0.1:8790/web-voice',
    }),
    // Live mode against a Supabase address that the test intercepts (phone-inactive.spec.ts).
    dashboardServer(4176, {
      VITE_MOCK_MODE: 'false',
      VITE_SUPABASE_URL: 'http://127.0.0.1:4177',
      VITE_SUPABASE_ANON_KEY: 'e2e-anon-key',
    }),
  ],
});

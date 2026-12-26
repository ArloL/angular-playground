import { defineConfig, devices } from '@playwright/test';

/** Set by server/with-mysql.sh and in CI; sync.spec.ts needs the MySQL it names. */
const withServer = !!process.env['APEZZI_TEST_DSN'];

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 2 : 0,
  workers: process.env['CI'] ? 1 : undefined,
  reporter: 'html',
  use: {
    baseURL: 'http://localhost:58967/angular-playground/',
    trace: 'on-first-retry',
  },
  testIgnore: withServer ? [] : /sync\.spec\.ts/,
  projects: [
    {
      name: 'Mobile Chrome',
      use: { ...devices['Pixel 5'], viewport: { width: 393, height: 851 } },
    },
    {
      // Typing, focus, scrolling and storage differ between the engines; the rest runs once.
      name: 'Mobile Safari',
      use: { ...devices['iPhone 13'] },
      grep: /@keyboard|@storage/,
      testIgnore: /sync\.spec\.ts/,
    },
  ],
  webServer: [
    {
      command: 'npm start',
      url: 'http://localhost:58967/angular-playground/',
      reuseExistingServer: !process.env['CI'],
    },
    ...(withServer
      ? [
          {
            command: 'node server/test/serve.mjs',
            port: 58999,
            reuseExistingServer: false,
            gracefulShutdown: { signal: 'SIGTERM' as const, timeout: 5_000 },
          },
        ]
      : []),
  ],
});

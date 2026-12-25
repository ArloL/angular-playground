import { defineConfig, devices } from '@playwright/test';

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
  projects: [
    {
      name: 'Mobile Chrome',
      use: { ...devices['Pixel 5'], viewport: { width: 393, height: 851 } },
    },
    {
      // Typing and focus differ between the engines; the rest runs once.
      name: 'Mobile Safari',
      use: { ...devices['iPhone 13'] },
      grep: /@keyboard/,
    },
  ],
  webServer: {
    command: 'npm start',
    url: 'http://localhost:58967/angular-playground/',
    reuseExistingServer: !process.env['CI'],
  },
});

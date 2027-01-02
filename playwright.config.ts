import { defineConfig, devices } from '@playwright/test';

/** Tests the built dashboard: run `npm run build` first. Every test starts its own server with its own projects. */
export default defineConfig({
  testDir: './e2e',
  outputDir: './test-results',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  workers: 2,
  timeout: 45_000,
  expect: { timeout: 8_000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    ...devices[process.env.PW_DEVICE ?? 'Desktop Chrome'],
    viewport: { width: 1440, height: 900 },
    locale: 'en-US',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // Set CHROME_PATH to use a browser that is already installed
    launchOptions: { executablePath: process.env.CHROME_PATH, firefoxUserPrefs: { 'dom.events.testing.asyncClipboard': true, 'ui.useOverlayScrollbars': 0 } },
  },
});

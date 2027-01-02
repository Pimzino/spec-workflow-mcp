import { defineConfig, devices } from '@playwright/test';

/** Such as 'Desktop Firefox', for other-browsers.yml. Everybody else uses Chromium. */
const { E2E_DEVICE: device = 'Desktop Chrome' } = process.env;

/** Tests the built dashboard: run `npm run build` first. Every test starts its own server with its own projects. */
export default defineConfig({
  testDir: './e2e',
  // These are long, and about the server and the texts. With them, WebKit also uses up the memory of a machine at GitHub
  testIgnore: device === 'Desktop Chrome' ? [] : /(active-directory|claude-plugin|company-login|languages|start-at-login)\.spec/,
  outputDir: './test-results',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  workers: 2,
  timeout: 45_000,
  expect: { timeout: 8_000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    ...devices[device],
    viewport: { width: 1440, height: 900 },
    locale: 'en-US',
    trace: 'retain-on-failure',
    // Set CHROME_PATH to use a browser that is already installed
    launchOptions: { executablePath: process.env.CHROME_PATH, firefoxUserPrefs: { 'dom.events.testing.asyncClipboard': true } },
  },
});

import { defineConfig } from '@playwright/test';

/** Tests the packed extension in a real VS Code. Set VSIX to the package, and VSCODE_VERSION for another version than the newest. */
export default defineConfig({
  testDir: './e2e',
  outputDir: './test-results',
  forbidOnly: Boolean(process.env.CI),
  // Every test starts its own editor
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: 'list',
});

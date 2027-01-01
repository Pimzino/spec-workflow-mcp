// Started at login by start.mjs, which --start-at-login writes next to the settings.
import { readFileSync, statSync, truncateSync } from 'fs';
import { dirname } from 'path';
import { START_FAILED, startWithoutWindow, type LoginSettings } from './start-at-login.js';

const MAX_LOG_BYTES = 1_000_000;
const [node, starter, noWindow] = process.argv;
process.chdir(dirname(starter));
const { port, noSharedWorktreeSpecs, env } = JSON.parse(readFileSync('settings.json', 'utf-8')) as LoginSettings;
Object.assign(process.env, env);

if (process.platform === 'win32' && !noWindow) {
  startWithoutWindow([node, starter]);
} else {
  if (statSync('dashboard.log').size > MAX_LOG_BYTES) truncateSync('dashboard.log');
  const { runDashboard } = await import('./index.js');
  await runDashboard(port, true, noSharedWorktreeSpecs, true).catch((error: Error) => {
    console.error(new Date().toISOString(), START_FAILED, error.message);
    process.exit(1);
  });
}

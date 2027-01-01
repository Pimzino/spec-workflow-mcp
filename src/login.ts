// Started by the entry that --start-at-login makes, with the path of its settings.
import { readFileSync, statSync, truncateSync } from 'fs';
import { dirname, join } from 'path';
import { START_FAILED, startWithoutWindow, type LoginSettings } from './start-at-login.js';

const MAX_LOG_BYTES = 1_000_000;
const [settingsFile, noWindow] = process.argv.slice(2);
const { port, noSharedWorktreeSpecs, env } = JSON.parse(readFileSync(settingsFile, 'utf-8')) as LoginSettings;
Object.assign(process.env, env);

if (process.platform === 'win32' && !noWindow) {
  startWithoutWindow([process.execPath, process.argv[1], settingsFile]);
} else {
  const log = join(dirname(settingsFile), 'dashboard.log');
  if (statSync(log).size > MAX_LOG_BYTES) truncateSync(log);
  process.chdir(dirname(settingsFile));
  const { runDashboard } = await import('./index.js');
  await runDashboard(port, true, noSharedWorktreeSpecs, true).catch((error: Error) => {
    console.error(new Date().toISOString(), START_FAILED, error.message);
    process.exit(1);
  });
}

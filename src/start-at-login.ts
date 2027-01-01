import assert from 'assert';
import { execFileSync, spawn, spawnSync } from 'child_process';
import { createHash } from 'crypto';
import { existsSync, openSync, readFileSync, realpathSync } from 'fs';
import { cp, mkdir, rm, writeFile } from 'fs/promises';
import { homedir } from 'os';
import { basename, dirname, isAbsolute, join } from 'path';
import { setTimeout as sleep } from 'timers/promises';
import { fileURLToPath, pathToFileURL } from 'url';
import { REFUSED_EXIT_CODE } from './core/auth-mode.js';
import { DashboardSessionManager, howToStop, isDashboardAt } from './core/dashboard-session.js';
import { getDefaultGlobalDir, getGlobalDir, SPEC_WORKFLOW_HOME_ENV } from './core/global-dir.js';
import { SPEC_WORKFLOW_SHARED_ROOT_ENV } from './core/git-utils.js';
import { isHere, isRunning } from './core/process-identity.js';
import { DEFAULT_DASHBOARD_PORT } from './core/security-utils.js';
import { toDashboardUrl, validateAndCheckPort } from './dashboard/utils.js';
import { ownFile } from './package-files.js';

const COMMAND = 'npx -y @pimzino/spec-workflow-mcp@latest --start-at-login';
const START_TIMEOUT_MS = 60_000;
/** Pause before a dashboard that failed starts again, for example because its port was taken. */
const RETRY_SECONDS = 30;

/** In the log when the dashboard could not start. */
export const START_FAILED = 'Could not start:';

/** What login.js needs to start the same dashboard again. */
export interface LoginSettings {
  port: number;
  noSharedWorktreeSpecs: boolean;
  env: Record<string, string>;
}

/** How one operating system starts a program when this user logs in. Adding it also starts the program now, removing it also stops it. */
interface LoginEntry {
  exists(): boolean;
  /** Throws when this system cannot start the command. */
  check?(command: string[]): void;
  add(command: string[]): Promise<void>;
  remove(): Promise<void>;
}

/**
 * Everything that belongs to start at login, apart from the entry itself.
 * Not in SPEC_WORKFLOW_HOME: that can be in a project, where an agent in a sandbox could change what runs at login.
 */
const folder = () => join(homedir(), `.${entryName()}-start-at-login`);
const starterFile = () => join(folder(), 'start.mjs');
const settingsFile = () => join(folder(), 'settings.json');
const logFile = () => join(folder(), 'dashboard.log');

/** Dashboards with a shared state of their own also have an entry of their own. */
function entryName(): string {
  const home = getGlobalDir();
  if (home === getDefaultGlobalDir()) return 'spec-workflow-mcp';
  return `spec-workflow-mcp.${basename(home).replace(/[^\w-]/g, '')}-${createHash('sha256').update(home).digest('hex').slice(0, 8)}`;
}

/** Only with full paths: a name alone would depend on the folder and the PATH of the caller. */
const run = (program: string, ...args: string[]) => execFileSync(program, args, { stdio: 'pipe', encoding: 'utf-8', windowsHide: true });
const succeeds = (program: string, ...args: string[]) => {
  const { status, error } = spawnSync(program, args, { stdio: 'ignore', windowsHide: true });
  if (error) throw error;
  return status === 0;
};

async function waitUntil(condition: () => boolean | Promise<boolean>, timeoutMs: number): Promise<boolean> {
  for (const end = Date.now() + timeoutMs; Date.now() < end; await sleep(200)) {
    if (await condition()) return true;
  }
  return false;
}

/** launchd.plist(5) and launchctl(1) */
function launchAgent(): LoginEntry {
  const launchctl = '/bin/launchctl';
  const label = `io.github.pimzino.${entryName()}`;
  const plist = join(homedir(), 'Library', 'LaunchAgents', `${label}.plist`);
  const domain = `gui/${process.getuid!()}`;
  const isLoaded = () => succeeds(launchctl, 'print', `${domain}/${label}`);
  const string = (text: string) => `<string>${text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</string>`;
  return {
    exists: () => existsSync(plist),
    async add(command) {
      await mkdir(dirname(plist), { recursive: true });
      await writeFile(plist, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>${string(label)}
  <key>ProgramArguments</key><array>${command.map(string).join('')}</array>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>ThrottleInterval</key><integer>${RETRY_SECONDS}</integer>
  <key>StandardErrorPath</key>${string(logFile())}
</dict>
</plist>
`);
      run(launchctl, 'bootstrap', domain, plist);
    },
    async remove() {
      if (isLoaded()) {
        // Reports an error while the program is still stopping, so look at the result instead
        succeeds(launchctl, 'bootout', `${domain}/${label}`);
        if (!await waitUntil(() => !isLoaded(), 20_000)) throw new Error(`launchd still runs ${label}`);
      }
      await rm(plist, { force: true });
    }
  };
}

/** systemd.service(5), systemd.syntax(7) and systemctl(1) */
function systemdUnit(): LoginEntry {
  const systemctl = ['/usr/bin/systemctl', '/bin/systemctl', '/run/current-system/sw/bin/systemctl'].find(path => existsSync(path));
  if (!systemctl) throw new Error('Start at login needs systemd on Linux, and this system does not have it. In Docker, the restart policy of the container does this.');
  const unit = `${entryName()}.service`;
  const noSpecifiers = (text: string) => text.replace(/%/g, '%%');
  const quote = (text: string) => `"${noSpecifiers(text).replace(/[\\"]/g, '\\$&')}"`;
  return {
    exists: () => succeeds(systemctl, '--user', 'is-enabled', '--quiet', unit),
    async add([program, ...args]) {
      const file = join(folder(), unit);
      // The colon switches off variables in the command
      await writeFile(file, `[Unit]
Description=Spec Workflow dashboard and MCP server
StartLimitIntervalSec=0

[Service]
ExecStart=:${[program, ...args].map(quote).join(' ')}
Restart=on-failure
RestartPreventExitStatus=${REFUSED_EXIT_CODE}
RestartSec=${RETRY_SECONDS}
StandardError=append:${noSpecifiers(logFile())}

[Install]
WantedBy=default.target
`);
      run(systemctl, '--user', 'enable', '--now', file);
    },
    async remove() {
      if (this.exists()) run(systemctl, '--user', 'disable', '--now', unit);
    }
  };
}

/** https://learn.microsoft.com/windows/win32/setupapi/run-and-runonce-registry-keys */
function runKey(): LoginEntry {
  assert(process.env.SystemRoot, 'Windows always sets SystemRoot');
  const reg = join(process.env.SystemRoot, 'System32', 'reg.exe');
  const value = ['HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', '/v', entryName()];
  const toLine = (command: string[]) => command.map(part => `"${part}"`).join(' ');
  return {
    exists: () => succeeds(reg, 'query', ...value),
    check(command) {
      const line = toLine(command);
      if (line.length > 260) throw new Error(`Windows allows 260 characters for a program that starts at login, but this has ${line.length}: ${line}`);
    },
    async add(command) {
      run(reg, 'add', ...value, '/t', 'REG_SZ', '/d', toLine(command), '/f');
      startWithoutWindow(command);
    },
    async remove() {
      const session = await new DashboardSessionManager().getDashboardSession();
      if (session?.startedAtLogin && isHere(session)) {
        // Another program can have its process ID by now, and another dashboard its port
        if (!await waitUntil(() => isDashboardAt(session.url, session.pid), 10_000)) {
          throw new Error(`No dashboard at ${session.url} says that it is process ${session.pid}, so nothing was ended. Look at the command line of this process in Task Manager, under Details. If it contains ${starterFile()}, end it. If not, delete activeSession.json in ${getGlobalDir()}. Then run this again.`);
        }
        process.kill(session.pid);
        if (!await waitUntil(() => !isRunning(session.pid), 20_000)) throw new Error(`The dashboard does not stop (process ${session.pid})`);
        // Windows ends it at once, so its session is still there. Looking for it removes it.
        await new DashboardSessionManager().getDashboardSession();
      }
      if (this.exists()) run(reg, 'delete', ...value, '/f');
    }
  };
}

/** Windows opens a console window for Node.js. This starts the program a second time, without one. */
export function startWithoutWindow([program, ...args]: string[]): void {
  const log = openSync(join(dirname(args[0]), basename(logFile())), 'a');
  spawn(program, [...args, '--no-window'], { detached: true, stdio: ['ignore', log, log] }).unref();
}

/** Throws when this system has no way to do it. */
function getEntry(): LoginEntry {
  switch (process.platform) {
    case 'darwin': return launchAgent();
    case 'win32': return runKey();
    case 'linux': return systemdUnit();
    default: throw new Error(`Start at login works on macOS, Windows and Linux, not on ${process.platform}.`);
  }
}

/** For the page of the dashboard. Null when this system cannot do it, such as a container. */
export function startsAtLogin(): boolean | null {
  let entry;
  try {
    entry = getEntry();
  } catch {
    return null;
  }
  return entry.exists();
}

/** The dashboard that start at login has started, if it answers. */
async function getLoginSession() {
  const session = await new DashboardSessionManager().getDashboardSession();
  return session?.startedAtLogin && await isDashboardAt(session.url, session.pid) ? session : null;
}

function readSettings(): LoginSettings | null {
  return existsSync(settingsFile()) ? JSON.parse(readFileSync(settingsFile(), 'utf-8')) as LoginSettings : null;
}

/** The variables of this terminal that the dashboard reads. At login, they would be missing. */
function getEnvironment(): Record<string, string> {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name, value]) => name.startsWith('SPEC_WORKFLOW_') && value)) as Record<string, string>;
  // Saved already. Here, it would undo a later choice
  delete env.SPEC_WORKFLOW_AUTH;
  // Relative to this folder, but login starts in another one
  env[SPEC_WORKFLOW_HOME_ENV] = getGlobalDir();
  if (env[SPEC_WORKFLOW_SHARED_ROOT_ENV] && !isAbsolute(env[SPEC_WORKFLOW_SHARED_ROOT_ENV])) {
    throw new Error(`${SPEC_WORKFLOW_SHARED_ROOT_ENV} must be a full path for start at login: ${env[SPEC_WORKFLOW_SHARED_ROOT_ENV]}`);
  }
  // For git. index.ts has already removed the folders of the current project.
  const { PATH = '' } = process.env;
  env.PATH = PATH;
  return env;
}

/** This Node.js, by the path that lives longest. */
function findNode(): string {
  // Some version managers start Node.js through a link that only this terminal has
  const node = realpathSync(process.execPath);
  // Homebrew deletes the folder of a version with the next update, and keeps this link to the current one
  const homebrew = node.replace(/\/Cellar\/([^/]+)\/[^/]+\//, '/opt/$1/');
  assert(existsSync(homebrew), `${homebrew} does not exist`);
  return homebrew;
}

/** The script that starts the dashboard. */
function findScript(): string {
  const script = fileURLToPath(ownFile('login.js'));
  if (/[\\/](dlx|dlx-[^\\/]+|bunx-[^\\/]+)[\\/]/.test(script)) {
    throw new Error(`This copy of Spec Workflow is temporary, so it cannot start at login: ${script}\nRun it with npx, or install it first.`);
  }
  return script;
}

/** npx may delete its copy of this package at any time, so that one is copied. */
async function placeScript(script: string): Promise<string> {
  const npx = script.match(/^(.*[\\/]_npx[\\/][^\\/]+)([\\/]node_modules[\\/].*)$/);
  if (!npx) return script;
  await cp(join(npx[1], 'node_modules'), join(folder(), 'node_modules'), { recursive: true, filter: source => basename(source) !== '.bin' });
  return join(folder(), npx[2]);
}

const readLog = () => existsSync(logFile()) ? readFileSync(logFile(), 'utf-8') : '';

async function removeAll(entry: LoginEntry): Promise<void> {
  await entry.remove();
  await rm(folder(), { recursive: true, force: true, maxRetries: 10 });
}

/** Also updates and restarts it. What is not given stays as it was. */
async function turnOn(port: number | undefined, noSharedWorktreeSpecs: boolean, auth?: string): Promise<void> {
  const entry = getEntry();
  const before = readSettings();
  const settings: LoginSettings = {
    port: port ?? before?.port ?? DEFAULT_DASHBOARD_PORT,
    noSharedWorktreeSpecs: noSharedWorktreeSpecs || (before?.noSharedWorktreeSpecs ?? false),
    env: { ...before?.env, ...getEnvironment() }
  };
  Object.assign(process.env, settings.env);
  const host = process.env.SPEC_WORKFLOW_BIND_ADDRESS ?? '127.0.0.1';

  // Everything that can be known before the old entry goes
  const script = findScript();
  const command = [findNode(), starterFile()];
  entry.check?.(command);
  const session = await new DashboardSessionManager().getDashboardSession();
  const running = session && await isDashboardAt(session.url) ? session : null;
  if (running && !running.startedAtLogin) {
    throw new Error(`A dashboard is already running at ${running.url}. Stop it first (${howToStop(running)}), then run this again.`);
  }
  if (running?.port !== settings.port) await validateAndCheckPort(settings.port, host);
  // Last, because it saves who has to sign in
  await (await import('./index.js')).createDashboardServer(settings.port, false, settings.noSharedWorktreeSpecs, true, auth);

  await removeAll(entry);
  try {
    await mkdir(folder(), { mode: 0o700 });
    await writeFile(settingsFile(), JSON.stringify(settings, null, 2));
    // One short path for the entry, because Windows allows few characters
    await writeFile(starterFile(), `import ${JSON.stringify(pathToFileURL(await placeScript(script)).href)};\n`);
    await entry.add(command);
    let started = false;
    await waitUntil(async () => (started = await getLoginSession() !== null) || readLog().includes(START_FAILED), START_TIMEOUT_MS);
    if (!started) {
      throw new Error(`The dashboard did not answer at ${toDashboardUrl(host, settings.port)}. If another program answers there, choose another port with --port.`);
    }
  } catch (error) {
    const log = readLog().slice(-2000);
    await removeAll(entry);
    throw new Error(`${(error as Error).message}\nStart at login is off.${log && `\n\nLog of the dashboard:\n${log}`}`);
  }
}

async function printStatus(entry: LoginEntry): Promise<void> {
  if (!entry.exists()) return console.error('Start at login is off.');
  const session = await getLoginSession();
  console.error(`Start at login is on.${session ? `
Dashboard:   ${session.url}
MCP server:  ${session.url}/mcp
Setup:       ${session.url}/connect` : `
The dashboard is not running now. The log says why.
To repair it, run: ${COMMAND} on`}
Log:         ${logFile()}
Update:      ${COMMAND} on
Turn off:    ${COMMAND} off${getGlobalDir() === getDefaultGlobalDir() ? '' : `
For both, set ${SPEC_WORKFLOW_HOME_ENV} to ${getGlobalDir()}`}`);
  if (!session) process.exitCode = 1;
}

export async function startAtLogin(action: string, port: number | undefined, noSharedWorktreeSpecs: boolean, auth?: string): Promise<void> {
  if (!['on', 'off', 'status'].includes(action)) throw new Error(`--start-at-login needs on, off or status, not "${action}"`);
  if (action === 'on') await turnOn(port, noSharedWorktreeSpecs, auth);
  const entry = getEntry();
  if (action === 'off') await removeAll(entry);
  await printStatus(entry);
  if (action === 'on') await (await import('./index.js')).printAuthLink(undefined, true);
}

#!/usr/bin/env node

import { SpecWorkflowMCPServer } from './server.js';
import { hasLogin, LOGIN_HELP, REFUSED_EXIT_CODE, StartRefused } from './core/auth-mode.js';
import { askDashboard, DashboardSessionManager, howToStop, isDashboardAt } from './core/dashboard-session.js';
import { homedir } from 'os';
import { resolveGitRoot, resolveGitWorkspaceRoot } from './core/git-utils.js';
import { PathUtils } from './core/path-utils.js';
import { getAllowedHostsFromEnv } from './core/request-guard.js';
import { DEFAULT_DASHBOARD_PORT } from './core/security-utils.js';
import { delimiter, dirname, isAbsolute, resolve } from 'path';
import { fileURLToPath } from 'url';
import { parseArgs } from 'util';
import { realpathSync } from 'fs';

function showHelp() {
  console.error(`
Spec Workflow MCP Server - A Model Context Protocol server for spec-driven development

USAGE:
  spec-workflow-mcp [path] [options]

ARGUMENTS:
  path                    Project path (defaults to current directory)
                         Supports ~ for home directory

OPTIONS:
  --help                  Show this help message
  --dashboard             Run the dashboard and the MCP server for all projects
                         at http://localhost:5000/mcp
  --port <number>         Specify dashboard port (1024-65535)
                         Default: 5000
                         Only use if port 5000 is unavailable
  --no-open               Don't automatically open browser when starting dashboard
                         Useful in restricted environments where browser launch is blocked
  --auth <off|password|accounts|external>
                         Who has to sign in to the dashboard. It is remembered
                         off: nobody, and it only answers on this computer (default)
                         password: you, from any device. Agents need a token
                         accounts: each person of a team, with a role. They sign
                         in with a password, the login of your company (SSO)
                         or their Windows account (Active Directory)
                         external: a proxy in front has the login
  --auth-link [username]  Print a link to set the password of the dashboard, for the
                         first time or when you forgot it. With accounts, say whose
  --start-at-login <on|off|status>
                         Start the dashboard whenever you log in to this computer
  --no-shared-worktree-specs
                         Disable shared .spec-workflow in git worktrees
                         Use workspace-local .spec-workflow instead of main repo

MODES OF OPERATION:

1. Dashboard with MCP over HTTP (recommended):
   spec-workflow-mcp --dashboard
   spec-workflow-mcp --dashboard --port 8080 --no-open

   Start it once and leave it running. It serves the dashboard at
   http://localhost:5000 and one MCP server for all projects at
   http://localhost:5000/mcp. Add that address to your AI tool once. A project
   appears in the dashboard when an agent makes its first call.
   Only ONE dashboard runs at a time.

   spec-workflow-mcp --dashboard --auth password

   Turns on a login, which you need before you open the dashboard on other
   devices, for example through a tunnel. It prints a link to set the password.
   For a team, use --auth accounts. It prints a link to create the first account.

   spec-workflow-mcp --start-at-login on
   spec-workflow-mcp --start-at-login on --port 8080

   Starts it now and at every login, without a terminal and without opening the
   browser. Run it again to update it or to change the port. "off" stops it and
   removes everything that "on" has added.

2. MCP server for one project over stdio (default):
   spec-workflow-mcp ~/my-project

   For AI tools that start the server themselves. It has no dashboard. Start
   that separately, as above.

PARAMETER FORMATS:
  --port 3456             Space-separated format
  --port=3456             Equals format

For more information, visit: https://github.com/Pimzino/spec-workflow-mcp
`);
}

function expandTildePath(path: string): string {
  if (path.startsWith('~/') || path === '~') {
    return path.replace('~', homedir());
  }
  return path;
}

function parsePort(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  if (!value) {
    throw new Error('--port parameter requires a value (e.g., --port 3000)');
  }

  const port = parseInt(value, 10);
  if (isNaN(port)) {
    throw new Error(`Invalid port number: ${value}. Port must be a number.`);
  }
  if (port < 1024 || port > 65535) {
    throw new Error(`Port ${port} is out of range. Port must be between 1024 and 65535.`);
  }
  return port;
}

function parseFlags(args: string[]) {
  try {
    return parseArgs({
      args,
      allowPositionals: true,
      options: {
        dashboard: { type: 'boolean', default: false },
        port: { type: 'string' },
        'no-open': { type: 'boolean', default: false },
        auth: { type: 'string' },
        'auth-link': { type: 'boolean', default: false },
        'start-at-login': { type: 'string' },
        'no-shared-worktree-specs': { type: 'boolean', default: false }
      }
    });
  } catch (error) {
    throw new Error(`${(error as Error).message}\nUse --help to see available options.`);
  }
}

export function parseArguments(args: string[]) {
  const { values, positionals } = parseFlags(args);
  const isDashboardMode = values.dashboard;
  const noSharedWorktreeSpecs = values['no-shared-worktree-specs'];
  const port = parsePort(values.port);
  const startAtLogin = values['start-at-login'];
  const authLink = values['auth-link'];

  // Agents receive these paths, so they must be absolute
  const projectPath = resolve(PathUtils.translatePath(expandTildePath(positionals[0] || process.cwd())));
  const workspacePath = resolve(resolveGitWorkspaceRoot(projectPath));
  const workflowRootPath = noSharedWorktreeSpecs ? workspacePath : resolve(resolveGitRoot(workspacePath));

  if (values.auth !== undefined && !isDashboardMode && startAtLogin !== 'on') {
    throw new Error('--auth belongs to the dashboard. Use it with --dashboard or with --start-at-login on.');
  }
  if (!positionals[0] && !isDashboardMode && !authLink && startAtLogin === undefined) {
    console.error(`Warning: No project path specified, using current directory: ${workspacePath}`);
    console.error('Consider specifying an explicit path for better clarity.');
  }

  return { workspacePath, workflowRootPath, isDashboardMode, noSharedWorktreeSpecs, port, noOpen: values['no-open'], startAtLogin, auth: values.auth, authLink, username: authLink ? positionals[0] : undefined };
}

/** Read a true/false environment variable. Any other value counts as not set. */
function envFlag(name: string): boolean | undefined {
  const value = process.env[name]?.toLowerCase();
  return value === 'true' ? true : value === 'false' ? false : undefined;
}

/** Checks the settings and remembers who has to sign in. It does not start yet. */
export async function createDashboardServer(port: number, autoOpen: boolean, noSharedWorktreeSpecs: boolean, startedAtLogin: boolean, authFlag?: string) {
  // Loaded here so MCP servers start without the web server code
  const { MultiProjectDashboardServer } = await import('./dashboard/multi-server.js');
  const { chooseMode, hasAccounts, saveMode } = await import('./dashboard/auth-choice.js');
  const { checkFolder } = await import('./dashboard/auth-folder.js');
  const { mode, fixed } = chooseMode(authFlag);
  // A variable can be left over, such as in the .env file of Docker. Only somebody who types it may remove people.
  if (mode === 'password' && fixed && authFlag === undefined && hasAccounts()) {
    throw new StartRefused(`The dashboard did not start. SPEC_WORKFLOW_AUTH is password, but this dashboard has accounts for several people.

To keep them, set SPEC_WORKFLOW_AUTH to accounts or remove it. To remove all people except one admin, start it once with --auth password.
Help: ${LOGIN_HELP}`);
  }
  const rateLimitEnabled = envFlag('SPEC_WORKFLOW_RATE_LIMIT_ENABLED');
  const corsEnabled = envFlag('SPEC_WORKFLOW_CORS_ENABLED');

  const server = new MultiProjectDashboardServer({
    autoOpen,
    port,
    noSharedWorktreeSpecs,
    startedAtLogin,
    bindAddress: process.env.SPEC_WORKFLOW_BIND_ADDRESS || undefined,
    auth: mode,
    authFixed: fixed,
    // The dashboard merges these over its defaults, so an unset flag must be absent
    security: {
      ...(rateLimitEnabled !== undefined && { rateLimitEnabled }),
      ...(corsEnabled !== undefined && { corsEnabled })
    }
  });
  if (hasLogin(mode)) await checkFolder();
  await saveMode(mode);
  return server;
}

/** Prints a link that gets somebody into the dashboard that runs. With onlyFirst, only if nobody can sign in yet. */
export async function printAuthLink(username?: string, onlyFirst = false): Promise<void> {
  const { chooseMode } = await import('./dashboard/auth-choice.js');
  // Not SPEC_WORKFLOW_AUTH of this terminal: the dashboard that runs can have been started in another one
  const { saved: mode } = chooseMode();
  if (!hasLogin(mode) && onlyFirst) return;
  if (!hasLogin(mode)) throw new Error('The dashboard has no login. Start it with --dashboard --auth password, or --auth accounts for a team, to turn one on.');
  const isThere = async (url: string) => await askDashboard(url, 10_000).catch((error: Error) => {
    if (error.name === 'TimeoutError') throw new Error(`The dashboard at ${url} has not answered for 10 seconds. It can be busy, so try again in a moment.`);
  }) !== undefined;
  const session = await new DashboardSessionManager().getDashboardSession(isThere);
  if (!session || !await isThere(session.url)) throw new Error('The dashboard is not running. Start it, then run this again.');
  const { Accounts } = await import('./dashboard/accounts.js');
  const { describeLink } = await import('./dashboard/utils.js');
  const accounts = await Accounts.open(session.port, mode);
  if (!onlyFirst || accounts.needsSetup()) console.error(describeLink(accounts.createLink(username), session.url, getAllowedHostsFromEnv()));
  accounts.close();
}

function stopOnSignal(stop: () => Promise<void>, signals: NodeJS.Signals[] = ['SIGINT', 'SIGTERM']) {
  for (const signal of signals) {
    process.on(signal, async () => {
      await stop();
      process.exit(0);
    });
  }
}

export async function runDashboard(port: number | undefined, noOpen: boolean, noSharedWorktreeSpecs: boolean, startedAtLogin = false, authFlag?: string) {
  const existingSession = await new DashboardSessionManager().getDashboardSession();
  // After a restart of the computer, another program can have the process id of the last dashboard
  if (existingSession && await isDashboardAt(existingSession.url)) {
    throw new Error(`Dashboard is already running at: ${existingSession.url}

You can:
  1. Use the existing dashboard at: ${existingSession.url}
  2. Stop it first (${howToStop(existingSession)}), then start a new one

Note: Only one dashboard instance is needed for all your projects.`);
  }

  console.error('Starting Unified Multi-Project Dashboard');
  console.error(port ? `Using custom port: ${port}` : `Using default port: ${DEFAULT_DASHBOARD_PORT}`);
  if (noOpen) {
    console.error('Browser auto-open disabled (--no-open)');
  }

  const dashboard = await createDashboardServer(port ?? DEFAULT_DASHBOARD_PORT, !noOpen, noSharedWorktreeSpecs, startedAtLogin, authFlag);
  const url = await dashboard.start().catch((error: Error) => {
    throw new Error(`Failed to start dashboard: ${error.message}`);
  });
  console.error(`Dashboard started at: ${url}`);
  console.error(`MCP server for your AI tools: ${url}/mcp`);
  console.error(`Setup for each AI tool: ${url}/connect`);
  console.error('A project appears when an agent makes its first call.');
  const setup = dashboard.describeSetup();
  if (setup) console.error(`Nobody can sign in yet.\n\n${setup}\n`);
  console.error('Press Ctrl+C to stop the dashboard');

  stopOnSignal(async () => {
    console.error('\nShutting down dashboard...');
    await dashboard.stop();
  });
}

async function runMcpServer(workflowRootPath: string, workspacePath: string) {
  console.error(`Starting Spec Workflow MCP Server for project: ${workflowRootPath}`);
  console.error(`Workspace path: ${workspacePath}`);
  console.error(`Working directory: ${process.cwd()}`);

  const server = new SpecWorkflowMCPServer(workflowRootPath, workspacePath);
  // Not for the dashboard: a handler would undo nohup, which keeps it running after a logout
  stopOnSignal(() => server.stop(), ['SIGINT', 'SIGTERM', 'SIGHUP']);
  await server.start();
}

/** For every program that we or our dependencies start by name: only absolute PATH folders count. */
function limitProgramSearch() {
  const { env } = process;
  // The same for Windows, which has one more folder than PATH
  env.NoDefaultCurrentDirectoryInExePath = '1';
  if (env.PATH === undefined) return;
  env.PATH = env.PATH.split(delimiter)
    .map(folder => folder.replace(/^(["'])(.*)\1$/, '$2')) // Windows allows quotes
    // npx adds node_modules/.bin folders, which are not for us
    .filter(folder => isAbsolute(folder) && !folder.split(/[\\/]/).includes('node_modules'))
    .join(delimiter) || dirname(process.execPath); // An empty PATH means the current folder
}

// Here and not in main(), so that it counts for everything that loads this file
limitProgramSearch();

export async function main() {
  try {
    const args = process.argv.slice(2);
    if (args.includes('--help') || args.includes('-h')) {
      showHelp();
      return;
    }

    const { workspacePath, workflowRootPath, isDashboardMode, noSharedWorktreeSpecs, port, noOpen, startAtLogin, auth, authLink, username } = parseArguments(args);

    if (authLink) return await printAuthLink(username);
    if (startAtLogin !== undefined) {
      await (await import('./start-at-login.js')).startAtLogin(startAtLogin, port, noSharedWorktreeSpecs, auth);
      return;
    }

    if (workspacePath !== workflowRootPath) {
      console.error('Git worktree detected.');
      console.error(`workspacePath=${workspacePath}`);
      console.error(`workflowRootPath=${workflowRootPath}`);
    } else if (noSharedWorktreeSpecs) {
      console.error('Shared worktree specs disabled. Using workspace-local .spec-workflow.');
      console.error(`workspacePath=${workspacePath}`);
    }

    if (isDashboardMode) {
      await runDashboard(port, noOpen, noSharedWorktreeSpecs, false, auth);
    } else {
      await runMcpServer(workflowRootPath, workspacePath);
    }
  } catch (error: any) {
    console.error('Error:', error.message);
    // A dependency of the dashboard cannot load on this Node.js version. cli.ts explains that.
    if (error.code === 'ERR_REQUIRE_ESM') throw error;
    process.exit(error instanceof StartRefused ? REFUSED_EXIT_CODE : 1);
  }
}

export function resolveEntrypoint(pathValue: string | undefined): string | undefined {
  if (!pathValue) return undefined;

  try {
    return realpathSync(pathValue);
  } catch {
    return resolve(pathValue);
  }
}

const entrypoint = resolveEntrypoint(process.argv[1]);
const currentFile = resolveEntrypoint(fileURLToPath(import.meta.url));

if (entrypoint && currentFile && currentFile === entrypoint) {
  main();
}

#!/usr/bin/env node

import { SpecWorkflowMCPServer } from './server.js';
import { DashboardSessionManager } from './core/dashboard-session.js';
import { homedir } from 'os';
import { resolveGitRoot, resolveGitWorkspaceRoot } from './core/git-utils.js';
import { PathUtils } from './core/path-utils.js';
import { isHere } from './core/process-identity.js';
import { resolve } from 'path';
import { fileURLToPath } from 'url';
import { parseArgs } from 'util';
import { realpathSync } from 'fs';

// Default dashboard port
const DEFAULT_DASHBOARD_PORT = 5000;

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
  --dashboard             Run dashboard-only mode (no MCP server)
  --port <number>         Specify dashboard port (1024-65535)
                         Default: 5000
                         Only use if port 5000 is unavailable
  --no-open               Don't automatically open browser when starting dashboard
                         Useful in restricted environments where browser launch is blocked
  --no-shared-worktree-specs
                         Disable shared .spec-workflow in git worktrees
                         Use workspace-local .spec-workflow instead of main repo

IMPORTANT:
  Only ONE dashboard instance runs at a time. All MCP servers connect to the
  same dashboard. The dashboard runs on port 5000 by default.

MODES OF OPERATION:

1. MCP Server Only (default):
   spec-workflow-mcp
   spec-workflow-mcp ~/my-project

   Starts MCP server without dashboard. Dashboard can be started separately.

2. Dashboard Only Mode:
   spec-workflow-mcp --dashboard
   spec-workflow-mcp --dashboard --port 8080
   spec-workflow-mcp --dashboard --no-open

   Runs only the web dashboard without MCP server (default port: 5000).
   Projects will automatically appear in the dashboard as MCP servers register.
   Only one dashboard instance is needed for all your projects.
   Use --no-open to prevent automatic browser launch (useful in restricted environments).

EXAMPLES:
  # Start MCP server in current directory (no dashboard)
  spec-workflow-mcp

  # Start MCP server in a specific project directory
  spec-workflow-mcp ~/projects/my-app

  # Run dashboard (default port 5000) - START THIS FIRST
  spec-workflow-mcp --dashboard

  # Run dashboard on custom port (if 5000 is unavailable)
  spec-workflow-mcp --dashboard --port 8080

TYPICAL WORKFLOW:
  1. Start the dashboard once:
     spec-workflow-mcp --dashboard

  2. Start MCP servers for your projects (in separate terminals):
     spec-workflow-mcp ~/project1
     spec-workflow-mcp ~/project2
     spec-workflow-mcp ~/project3

  All projects will appear in the same dashboard at http://localhost:5000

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

  // Agents receive these paths, so they must be absolute
  const projectPath = resolve(PathUtils.translatePath(expandTildePath(positionals[0] || process.cwd())));
  const workspacePath = resolve(resolveGitWorkspaceRoot(projectPath));
  const workflowRootPath = noSharedWorktreeSpecs ? workspacePath : resolve(resolveGitRoot(workspacePath));

  if (!positionals[0] && !isDashboardMode) {
    console.error(`Warning: No project path specified, using current directory: ${workspacePath}`);
    console.error('Consider specifying an explicit path for better clarity.');
  }

  return { workspacePath, workflowRootPath, isDashboardMode, noSharedWorktreeSpecs, port, noOpen: values['no-open'] };
}

/** Read a true/false environment variable. Any other value counts as not set. */
function envFlag(name: string): boolean | undefined {
  const value = process.env[name]?.toLowerCase();
  return value === 'true' ? true : value === 'false' ? false : undefined;
}

async function createDashboardServer(port: number, autoOpen: boolean) {
  // Loaded here so MCP servers start without the web server code
  const { MultiProjectDashboardServer } = await import('./dashboard/multi-server.js');
  const rateLimitEnabled = envFlag('SPEC_WORKFLOW_RATE_LIMIT_ENABLED');
  const corsEnabled = envFlag('SPEC_WORKFLOW_CORS_ENABLED');

  try {
    return new MultiProjectDashboardServer({
      autoOpen,
      port,
      bindAddress: process.env.SPEC_WORKFLOW_BIND_ADDRESS || undefined,
      allowExternalAccess: envFlag('SPEC_WORKFLOW_ALLOW_EXTERNAL_ACCESS'),
      // The dashboard merges these over its defaults, so an unset flag must be absent
      security: {
        ...(rateLimitEnabled !== undefined && { rateLimitEnabled }),
        ...(corsEnabled !== undefined && { corsEnabled })
      }
    });
  } catch (error: any) {
    if (error.message.includes('SECURITY ERROR') || error.message.includes('non-localhost')) {
      throw new Error(`${error.message}

To fix this, either:
  1. Use localhost binding (secure):
     export SPEC_WORKFLOW_BIND_ADDRESS=127.0.0.1

  2. Explicitly allow external access (insecure):
     export SPEC_WORKFLOW_ALLOW_EXTERNAL_ACCESS=true
`);
    }
    throw error;
  }
}

function stopOnSignal(stop: () => Promise<void>, signals: NodeJS.Signals[] = ['SIGINT', 'SIGTERM']) {
  for (const signal of signals) {
    process.on(signal, async () => {
      await stop();
      process.exit(0);
    });
  }
}

async function runDashboard(port: number | undefined, noOpen: boolean) {
  const existingSession = await new DashboardSessionManager().getDashboardSession();
  if (existingSession) {
    throw new Error(`Dashboard is already running at: ${existingSession.url}

You can:
  1. Use the existing dashboard at: ${existingSession.url}
  2. Stop it first (${isHere(existingSession) ? `Ctrl+C or kill ${existingSession.pid}` : 'where it was started, such as in Docker'}), then start a new one

Note: Only one dashboard instance is needed for all your projects.`);
  }

  console.error('Starting Unified Multi-Project Dashboard');
  console.error(port ? `Using custom port: ${port}` : `Using default port: ${DEFAULT_DASHBOARD_PORT}`);
  if (noOpen) {
    console.error('Browser auto-open disabled (--no-open)');
  }

  const dashboard = await createDashboardServer(port ?? DEFAULT_DASHBOARD_PORT, !noOpen);
  const url = await dashboard.start().catch((error: Error) => {
    throw new Error(`Failed to start dashboard: ${error.message}`);
  });
  console.error(`Dashboard started at: ${url}`);
  console.error('Projects will automatically appear as MCP servers register.');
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

export async function main() {
  try {
    const args = process.argv.slice(2);
    if (args.includes('--help') || args.includes('-h')) {
      showHelp();
      return;
    }

    const { workspacePath, workflowRootPath, isDashboardMode, noSharedWorktreeSpecs, port, noOpen } = parseArguments(args);

    if (workspacePath !== workflowRootPath) {
      console.error('Git worktree detected.');
      console.error(`workspacePath=${workspacePath}`);
      console.error(`workflowRootPath=${workflowRootPath}`);
    } else if (noSharedWorktreeSpecs) {
      console.error('Shared worktree specs disabled. Using workspace-local .spec-workflow.');
      console.error(`workspacePath=${workspacePath}`);
    }

    if (isDashboardMode) {
      await runDashboard(port, noOpen);
    } else {
      await runMcpServer(workflowRootPath, workspacePath);
    }
  } catch (error: any) {
    console.error('Error:', error.message);
    // A dependency of the dashboard cannot load on this Node.js version. cli.ts explains that.
    if (error.code === 'ERR_REQUIRE_ESM') throw error;
    process.exit(1);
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

import { Server, ProtocolError, ProtocolErrorCode } from '@modelcontextprotocol/server';
import { serveStdio, StdioServerTransport, type StdioServerHandle } from '@modelcontextprotocol/server/stdio';
import { handleToolCall, listTools } from './tools/index.js';
import { handlePromptGet, listPrompts } from './prompts/index.js';
import { validateProjectPath } from './core/path-utils.js';
import { WorkspaceInitializer } from './core/workspace-initializer.js';
import { packageFile } from './package-files.js';
import { ProjectRegistry } from './core/project-registry.js';
import { DashboardSessionManager } from './core/dashboard-session.js';
import { checkNewProject } from './dashboard/auth-folder.js';
import { GetContext, ToolContext } from './types.js';
import { readFileSync } from 'fs';
import { PassThrough } from 'stream';

const { version } = JSON.parse(readFileSync(packageFile('package.json'), 'utf-8')) as { version: string };

/** Answers MCP requests, over stdio and HTTP. A shared server works for all projects, so every call must name its project. */
export function createServer(getContext: GetContext, shared = false): Server {
  const server = new Server({ name: 'spec-workflow-mcp', version }, { capabilities: { tools: {}, prompts: {} } });

  server.setRequestHandler('tools/list', () => ({ tools: listTools(shared) }));
  server.setRequestHandler('tools/call', ({ params }) => handleToolCall(params.name, params.arguments ?? {}, getContext, shared));
  server.setRequestHandler('prompts/list', () => ({ prompts: listPrompts(shared) }));
  server.setRequestHandler('prompts/get', ({ params }) => handlePromptGet(params.name, params.arguments ?? {}, getContext, shared));

  return server;
}

/** The MCP server for one project, which an AI tool starts and talks to over stdio. */
export class SpecWorkflowMCPServer {
  private projectRegistry = new ProjectRegistry();
  private registered = false;
  private startupError?: string;
  private connection?: StdioServerHandle;
  private stopping?: Promise<void>;

  /**
   * @param projectPath Folder that holds .spec-workflow
   * @param workspacePath Folder or worktree that identifies the project in the registry
   */
  constructor(private projectPath: string, private workspacePath: string) {}

  async start(): Promise<void> {
    // Clients hide stderr and only show "Connection closed" when a server exits.
    // So a failed start keeps the server up and every call reports the reason.
    try {
      await this.prepareProject();
    } catch (error) {
      this.startupError = `Spec Workflow could not start. ${error instanceof Error ? error.message : String(error)}`;
      console.error(this.startupError);
    }

    this.connect();
  }

  private async prepareProject(): Promise<void> {
    try {
      await validateProjectPath(this.projectPath);
      await validateProjectPath(this.workspacePath);
    } catch (error) {
      throw new Error(
        `${(error as Error).message}\n` +
        'Set the project path in your MCP client configuration to an existing folder that this server can read and write, ' +
        'then restart the server. If the server runs in a container, the folder must exist inside that container. ' +
        `The server runs in: ${process.cwd()}`
      );
    }

    checkNewProject(this.workspacePath, this.projectPath);
    await new WorkspaceInitializer(this.projectPath, version).initializeWorkspace();

    const projectId = await this.projectRegistry.registerProject(this.workspacePath, process.pid, {
      workflowRootPath: this.projectPath
    });
    this.registered = true;
    console.error(`Project registered: ${projectId}`);
  }

  private connect(): void {
    // The SDK drops unanswered requests when its input ends, so it never sees the end of stdin.
    // Node emits beforeExit when stdin has ended and no work is left, which means all answers are written.
    const input = new PassThrough();
    process.stdin.pipe(input, { end: false });
    process.once('beforeExit', () => this.stop());

    process.stdin.on('error', async error => {
      console.error('stdin error:', error);
      await this.stop();
      process.exit(1);
    });

    const transport = new StdioServerTransport(input);
    this.connection = serveStdio(() => createServer(() => this.getContext()), {
      transport,
      onerror: error => console.error('MCP error:', error.message)
    });

    // The client stopped reading, or sent a message over the size limit
    const onclose = transport.onclose;
    transport.onclose = async () => {
      onclose?.();
      if (this.stopping) return;
      await this.stop();
      process.exit(0);
    };
  }

  /** Runs on every call, because the dashboard can start, stop or move at any time. */
  private async getContext(): Promise<ToolContext> {
    if (this.startupError) {
      throw new ProtocolError(ProtocolErrorCode.InternalError, this.startupError);
    }

    const session = await new DashboardSessionManager().getDashboardSession().catch(() => null);
    return {
      projectPath: this.projectPath,
      workspacePath: this.workspacePath,
      dashboardUrl: session?.url
    };
  }

  stop(): Promise<void> {
    this.stopping ??= this.shutDown();
    return this.stopping;
  }

  private async shutDown(): Promise<void> {
    await this.connection?.close();
    if (!this.registered) return;

    try {
      await this.projectRegistry.unregisterProject(this.workspacePath, process.pid);
      console.error('Unregistered. The project stays in the dashboard.');
    } catch (error) {
      console.error('Could not unregister the project:', error);
    }
  }
}

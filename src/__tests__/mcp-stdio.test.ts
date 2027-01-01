import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { spawn, execFileSync, type ChildProcess } from 'child_process';
import {
  copyFileSync, cpSync, existsSync, globSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync
} from 'fs';
import { tmpdir } from 'os';
import { delimiter, dirname, join, resolve, sep } from 'path';
import { pathToFileURL } from 'url';
import { transformWithOxc } from 'vite';
import { getFreePort } from '../dashboard/__tests__/dashboard-harness.js';

const scratch = realpathSync.native(mkdtempSync(join(tmpdir(), 'specwf-stdio-')));

// Compiles the source once, so a stale build cannot pass.
// Set MCP_TEST_ENTRY=dist/index.js to test the build instead.
const entry = process.env.MCP_TEST_ENTRY ? resolve(process.env.MCP_TEST_ENTRY) : join(scratch, 'package', 'dist', 'index.js');

beforeAll(async () => {
  if (process.env.MCP_TEST_ENTRY) return;
  const target = join(scratch, 'package');
  for (const file of globSync('{*.ts,{core,dashboard,dashboard/routes,prompts,tools}/*.ts}', { cwd: 'src' })) {
    const output = join(target, 'dist', file.replace(/\.ts$/, '.js'));
    mkdirSync(dirname(output), { recursive: true });
    writeFileSync(output, (await transformWithOxc(readFileSync(join('src', file), 'utf-8'), file)).code);
  }
  cpSync('src/markdown', join(target, 'dist', 'markdown'), { recursive: true });
  cpSync('package.json', join(target, 'package.json'));
  symlinkSync(resolve('node_modules'), join(target, 'node_modules'), 'junction');
});

const running = new Set<{ child: ChildProcess; exited: Promise<unknown> }>();

afterAll(async () => {
  // A failed test leaves its server running, and Windows cannot delete the folder of a running process
  for (const { child } of running) child.kill();
  await Promise.all([...running].map(({ exited }) => exited));
  rmSync(scratch, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

const LEGACY_VERSIONS = ['2024-11-05', '2025-03-26', '2025-06-18', '2025-11-25'];
const MODERN_VERSION = '2026-07-28';
const TOOLS = ['spec-workflow-guide', 'steering-guide', 'spec-status', 'approvals', 'log-implementation'];
const PROMPTS = [
  'create-spec', 'create-steering-doc', 'implement-task', 'spec-status',
  'inject-spec-workflow-guide', 'inject-steering-guide', 'refresh-tasks'
];

function writeSpec(projectPath: string) {
  const spec = join(projectPath, '.spec-workflow', 'specs', 'demo');
  mkdirSync(spec, { recursive: true });
  writeFileSync(join(spec, 'requirements.md'), '# Requirements\n');
  writeFileSync(join(spec, 'design.md'), '# Design\n');
  writeFileSync(join(spec, 'tasks.md'), '# Tasks\n\n- [ ] 1. Build it\n  - File: a.ts\n');
}

/** Every test gets its own project, so tests can run at the same time. */
function createWorkspace() {
  const root = mkdtempSync(join(scratch, 'test-'));
  const project = join(root, 'project');
  const home = join(root, 'home');
  mkdirSync(project);
  writeSpec(project);
  return {
    root,
    project,
    home,
    start: (args = [project], env: Record<string, string> = {}) => startServer(root, args, { SPEC_WORKFLOW_HOME: home, ...env })
  };
}

interface Message { id?: number; method?: string; result?: any; error?: { code: number; message: string; data?: any } }

/** Speaks raw JSON-RPC, one message per line. Fails on anything else on stdout. */
function startServer(cwd: string, args: string[], env: Record<string, string>) {
  const child = spawn(process.execPath, [entry, ...args], {
    cwd,
    env: { ...process.env, ...env }
  });
  const messages: Message[] = [];
  const waiters: Array<() => void> = [];
  let buffer = '';
  let stderr = '';
  child.stderr.on('data', chunk => { stderr += chunk; });
  child.stdout.setEncoding('utf-8').on('data', chunk => {
    buffer += chunk;
    const lines = buffer.split('\n');
    buffer = lines.pop()!;
    for (const line of lines) {
      const message = JSON.parse(line);
      expect(message.jsonrpc).toBe('2.0');
      messages.push(message);
    }
    waiters.splice(0).forEach(wake => wake());
  });
  const exited = new Promise<number | null>(done => child.on('close', code => {
    done(code);
    waiters.splice(0).forEach(wake => wake());
  }));

  const server = { child, exited };
  running.add(server);
  void exited.then(() => running.delete(server));

  const send = (...batch: object[]) =>
    child.stdin.write(batch.map(message => JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n').join(''));

  return {
    child,
    messages,
    send,
    stderr: () => stderr,
    answer: (id: number) => messages.find(message => message.id === id && (message.result || message.error)),
    async request(id: number, method: string, params: object = {}): Promise<Message> {
      send({ id, method, params });
      while (!this.answer(id)) {
        if (child.exitCode !== null) throw new Error(`Server exited before answer ${id}: ${stderr}`);
        await new Promise<void>(wake => waiters.push(wake));
      }
      return this.answer(id)!;
    },
    /** Close stdin and wait for the exit. Returns the exit code and how long the exit took. */
    async end() {
      const start = Date.now();
      child.stdin.end();
      const code = await exited;
      expect(buffer).toBe('');
      return { code, ms: Date.now() - start };
    }
  };
}

const initialize = (version: string) => [
  { id: 0, method: 'initialize', params: { protocolVersion: version, capabilities: {}, clientInfo: { name: 'test', version: '1' } } },
  { method: 'notifications/initialized' }
];

const modern = (params: object = {}, version = MODERN_VERSION) => ({
  ...params,
  _meta: {
    'io.modelcontextprotocol/protocolVersion': version,
    'io.modelcontextprotocol/clientInfo': { name: 'test', version: '1' },
    'io.modelcontextprotocol/clientCapabilities': {}
  }
});

const requestApproval = {
  name: 'approvals',
  arguments: {
    action: 'request', title: 'Review', filePath: '.spec-workflow/specs/demo/requirements.md',
    type: 'document', category: 'spec', categoryName: 'demo'
  }
};
/** Agents get forward slashes on every system */
const agentPath = (path: string) => path.split(sep).join('/');
const text = (message?: Message): string => message?.result.content[0].text;
const body = (message?: Message) => JSON.parse(text(message));
const promptText = (message?: Message): string => message?.result.messages[0].content.text;

const session = (wrap: (params: object) => object) => [
  { id: 1, method: 'tools/list', params: wrap({}) },
  { id: 2, method: 'tools/call', params: wrap({ name: 'spec-status', arguments: { specName: 'demo' } }) },
  { id: 3, method: 'tools/call', params: wrap(requestApproval) },
  { id: 4, method: 'prompts/list', params: wrap({}) },
  { id: 5, method: 'prompts/get', params: wrap({ name: 'create-spec', arguments: { specName: 'demo', documentType: 'design' } }) }
];

function expectSessionAnswers(server: ReturnType<typeof startServer>, project: string) {
  expect(server.answer(1)?.result.tools.map((tool: any) => tool.name)).toEqual(TOOLS);
  expect(server.answer(2)?.result.isError).toBe(false);
  expect(body(server.answer(2)).data.overallStatus).toBe('implementing');
  expect(server.answer(3)?.result.isError).toBe(false);
  expect(server.answer(4)?.result.prompts.map((prompt: any) => prompt.name)).toEqual(PROMPTS);
  expect(promptText(server.answer(5))).toContain(`${agentPath(project)}/.spec-workflow`);
}

describe('MCP over stdio', { timeout: 60_000, concurrent: true }, () => {
  describe.each(LEGACY_VERSIONS)('protocol %s', version => {
    it('answers everything when the client closes stdin right after sending', async () => {
      const { project, start } = createWorkspace();
      const server = start();
      server.send(...initialize(version), ...session(params => params));
      expect((await server.end()).code).toBe(0);

      expect(server.answer(0)?.result.protocolVersion).toBe(version);
      expect(server.answer(0)?.result.serverInfo.name).toBe('spec-workflow-mcp');
      expectSessionAnswers(server, project);
      expect(server.messages).toHaveLength(6);
    });

    it('stays up while stdin is open and exits promptly after it closes', async () => {
      const { project, start } = createWorkspace();
      const server = start();
      expect((await server.request(0, 'initialize', initialize(version)[0].params)).result.protocolVersion).toBe(version);
      server.send(initialize(version)[1]);
      for (const { id, method, params } of session(params => params)) await server.request(id, method, params);
      expectSessionAnswers(server, project);

      const { code, ms } = await server.end();
      expect(code).toBe(0);
      expect(ms).toBeLessThan(5000);
    });
  });

  describe(`protocol ${MODERN_VERSION}`, () => {
    it('answers discovery and a full session without a handshake', async () => {
      const { project, start } = createWorkspace();
      const server = start();
      server.send({ id: 0, method: 'server/discover', params: modern() }, ...session(modern));
      expect((await server.end()).code).toBe(0);

      expect(server.answer(0)?.result).toMatchObject({
        supportedVersions: [MODERN_VERSION],
        capabilities: { tools: {}, prompts: {} },
        resultType: 'complete',
        cacheScope: 'private',
        _meta: { 'io.modelcontextprotocol/serverInfo': { name: 'spec-workflow-mcp' } }
      });
      expectSessionAnswers(server, project);
      for (let id = 1; id <= 5; id++) expect(server.answer(id)?.result.resultType).toBe('complete');
    });

    it('names the supported version when a client asks for an unknown one', async () => {
      const { start } = createWorkspace();
      const server = start();
      const { error } = await server.request(1, 'server/discover', modern({}, '2099-01-01'));
      expect(error?.code).toBe(-32022);
      expect(error?.data.supported).toContain(MODERN_VERSION);
      await server.end();
    });

    it('lets a client fall back to initialize after discovery', async () => {
      const { start } = createWorkspace();
      const server = start();
      await server.request(1, 'server/discover', modern());
      const { result } = await server.request(2, 'initialize', initialize('2025-06-18')[0].params);
      expect(result.protocolVersion).toBe('2025-06-18');
      expect((await server.request(3, 'tools/list')).result.tools).toHaveLength(TOOLS.length);
      await server.end();
    });

    it('ends an open subscription instead of waiting for it', async () => {
      const { start } = createWorkspace();
      const server = start();
      server.send({ id: 1, method: 'subscriptions/listen', params: modern({ notifications: { toolsListChanged: true } }) });
      await server.request(2, 'tools/call', modern({ name: 'spec-workflow-guide' })); // The start is over, so only the end counts
      const { code, ms } = await server.end();
      expect(code).toBe(0);
      expect(ms).toBeLessThan(5000);
      expect(server.answer(1)?.result).toBeDefined();
    });
  });

  it('writes every answer to a client that reads slowly', async () => {
    const { start } = createWorkspace();
    const server = start();
    server.child.stdout.pause();
    const calls = Array.from({ length: 100 }, (_, index) => ({
      id: index + 1, method: 'tools/call', params: { name: 'spec-workflow-guide', arguments: {} }
    }));
    server.send(...initialize('2025-06-18'), ...calls);
    const ended = server.end();
    setTimeout(() => server.child.stdout.resume(), 1500);
    expect((await ended).code).toBe(0);
    expect(server.messages).toHaveLength(101);
  });

  it('does not mistake a repository for a worktree', async () => {
    const { project, start } = createWorkspace();
    execFileSync('git', ['-C', project, 'init', '-q']);
    const server = start();
    await server.request(0, 'initialize', initialize('2025-06-18')[0].params);
    await server.end();
    expect(server.stderr()).toContain(`Workspace: ${project}\nSpecs in: ${project}\n`);
  });

  it('starts other programs only from absolute PATH folders', async () => {
    const { root, home } = createWorkspace();
    const tools = mkdtempSync(join(scratch, 'tools-'));
    const log = join(tools, 'log');
    const windows = process.platform === 'win32';
    // Windows starts only real programs, so there a copy of Node.js writes the log
    const logger = join(tools, 'logger.mjs');
    writeFileSync(logger, `import { appendFileSync } from 'fs';
      if (!/node\\.exe$/i.test(process.execPath)) { appendFileSync(${JSON.stringify(log)}, process.execPath + '\\n'); process.exit(); }`);
    const addProgram = (folder: string, name: string) => {
      mkdirSync(folder, { recursive: true });
      if (windows) copyFileSync(process.execPath, join(folder, `${name}.exe`));
      else writeFileSync(join(folder, name), `#!/bin/sh\necho "$0" >> '${log}'\n`, { mode: 0o755 });
    };
    // Only macOS finds the browser by name
    const names = process.platform === 'darwin' ? ['git', 'open'] : ['git'];
    const modules = join(root, 'node_modules', '.bin');
    for (const name of names) for (const folder of [root, modules, tools]) addProgram(folder, name);

    const started = () => [...new Set(readFileSync(log, 'utf-8').split('\n').filter(Boolean))].sort();
    const environment = (folders: string[]) => ({
      SPEC_WORKFLOW_HOME: home,
      PATH: folders.join(delimiter),
      ...(windows && { NODE_OPTIONS: `--import=${pathToFileURL(logger)}` })
    });
    const run = async (folders: string[], args: string[], use: (server: ReturnType<typeof startServer>) => Promise<unknown>) => {
      writeFileSync(log, '');
      const server = startServer(root, args, environment(folders));
      await use(server);
      const exited = new Promise(done => server.child.on('close', done));
      server.child.kill();
      await exited;
      return started();
    };
    const callTool = async (server: ReturnType<typeof startServer>) => {
      await server.request(0, 'initialize', initialize('2025-06-18')[0].params);
      await server.request(1, 'tools/call', { name: 'spec-workflow-guide' }); // Waits until the server knows its project
    };
    const program = (name: string, folder = tools) => join(folder, windows ? `${name}.exe` : name);

    // To compare: started without the server, the one in the project runs
    execFileSync('git', { cwd: root, env: { ...process.env, ...environment(windows ? [tools] : ['', tools]) } });
    expect(started().map(path => resolve(root, path))).toEqual([program('git', root)]);

    expect(await run(['', '.', modules], [], callTool)).toEqual([]);
    expect(await run(['', '.', modules, tools], [], callTool)).toEqual([program('git')]);

    const port = await getFreePort();
    const args = ['--dashboard', '--port', String(port), ...(names.includes('open') ? [] : ['--no-open'])];
    expect(await run(['', '.', modules, tools], args, async server => {
      await vi.waitFor(() => expect(server.stderr()).toContain('Dashboard started at'), 20_000);
      await vi.waitFor(() => expect(started()).toEqual(names.filter(name => name !== 'git').map(name => program(name))), 20_000); // The browser starts in the background
      for (const [path, body] of [
        ['api/projects/add', { projectPath: root }],
        ['mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'spec-workflow-guide', arguments: { projectPath: root } } }]
      ] as const) {
        writeFileSync(log, '');
        const answer = await fetch(`http://127.0.0.1:${port}/${path}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
          body: JSON.stringify(body)
        });
        expect(answer.status).toBe(200);
        expect(await answer.text()).not.toContain('"isError":true');
        expect(started()).toEqual([program('git')]);
      }
    })).toEqual([program('git')]);
  }, 60_000);

  it('exits when the client stops reading', async () => {
    const { start } = createWorkspace();
    const server = start();
    await server.request(0, 'initialize', initialize('2025-06-18')[0].params);
    const exited = new Promise(done => server.child.on('exit', done));
    server.child.stdout.destroy();
    server.send({ id: 1, method: 'tools/list' });
    expect(await exited).toBe(0);
  });

  // Windows has no signals: kill() ends the process at once, so it cannot clean up
  it.skipIf(process.platform === 'win32').each(['SIGTERM', 'SIGHUP'] as const)('exits on %s and leaves the project in the registry without an agent', async signal => {
    const { project, home, start } = createWorkspace();
    const server = start();
    await server.request(0, 'initialize', initialize('2025-06-18')[0].params);
    await server.request(1, 'tools/call', { name: 'spec-workflow-guide' });
    const registry = join(home, 'activeProjects.json');
    const entries = () => Object.values(JSON.parse(readFileSync(registry, 'utf-8'))) as { projectPath: string; instances: unknown[] }[];
    expect(entries()).toMatchObject([{ projectPath: project, instances: [{ pid: server.child.pid }] }]);
    const exited = new Promise(done => server.child.on('exit', done));
    server.child.kill(signal);
    expect(await exited).toBe(0);
    expect(entries()).toMatchObject([{ projectPath: project, instances: [] }]);
  });

  describe('errors', () => {
    it('uses protocol errors for unknown names and tool errors the model can read for bad arguments', async () => {
      const { project, start } = createWorkspace();
      const server = start();
      await server.request(0, 'initialize', initialize('2025-06-18')[0].params);

      expect((await server.request(1, 'tools/call', { name: 'nope' })).error).toMatchObject({ code: -32602, message: 'Unknown tool: nope' });
      expect((await server.request(2, 'prompts/get', { name: 'nope' })).error).toMatchObject({ code: -32602, message: 'Unknown prompt: nope' });
      expect((await server.request(3, 'prompts/get', { name: 'create-spec' })).error?.message).toContain('specName, documentType');
      expect((await server.request(4, 'prompts/get', {
        name: 'create-spec', arguments: { specName: 'demo', documentType: 'nope' }
      })).error?.code).toBe(-32602);

      const missing = await server.request(5, 'tools/call', { name: 'spec-status' });
      expect(missing.result.isError).toBe(true);
      expect(text(missing)).toContain("must have required property 'specName'");
      const wrongType = await server.request(6, 'tools/call', { name: 'spec-status', arguments: { specName: 5 } });
      expect(text(wrongType)).toContain('arguments/specName must be string');

      // Some clients send null for an argument that is not given
      const unset = await server.request(8, 'tools/call', { name: 'spec-status', arguments: { specName: 'demo', projectPath: null } });
      expect(unset.result.isError).toBe(false);
      const required = await server.request(9, 'tools/call', { name: 'spec-status', arguments: { specName: null } });
      expect(text(required)).toContain('arguments/specName must be string');

      const folder = await server.request(10, 'tools/call', { name: 'approvals', arguments: { ...requestApproval.arguments, filePath: project } });
      expect(folder.result.isError).toBe(true);
      expect(text(folder)).toContain('filePath must name a file');

      // Some clients add a placeholder argument to tools without parameters
      const placeholder = await server.request(7, 'tools/call', { name: 'steering-guide', arguments: { random_string: 'x' } });
      expect(placeholder.result.isError).toBe(false);
      await server.end();
    });

    it('starts with a missing project path, explains the problem and creates nothing', async () => {
      const { root, home, start } = createWorkspace();
      const missing = join(root, 'missing', 'project');
      const server = start([missing]);
      await server.request(0, 'initialize', initialize('2025-06-18')[0].params);
      expect((await server.request(1, 'tools/list')).result.tools).toHaveLength(TOOLS.length);

      const call = await server.request(2, 'tools/call', { name: 'spec-workflow-guide' });
      expect(call.result.isError).toBe(true);
      expect(body(call).message).toContain(`Project path does not exist: ${missing}`);
      expect((await server.request(3, 'tools/call', requestApproval)).result.isError).toBe(true);
      expect((await server.request(4, 'prompts/get', { name: 'inject-steering-guide' })).error?.message).toContain(missing);

      expect((await server.end()).code).toBe(0);
      expect(existsSync(join(root, 'missing'))).toBe(false);
      expect(existsSync(join(home, 'activeProjects.json'))).toBe(false);
    });
  });

  it('finds a dashboard that starts after the server', async () => {
    const { home, start } = createWorkspace();
    const server = start();
    await server.request(0, 'initialize', initialize('2025-06-18')[0].params);
    const log = {
      name: 'log-implementation',
      arguments: {
        specName: 'demo', taskId: '1', summary: 'Built it', filesModified: [], filesCreated: ['a.ts'],
        statistics: { linesAdded: 1, linesRemoved: 0 }, artifacts: {}
      }
    };
    const before = await server.request(1, 'tools/call', log);
    expect(before.result.isError).toBe(false);
    expect(text(before)).not.toContain('undefined');

    const url = 'http://localhost:5729';
    writeFileSync(join(home, 'activeSession.json'), JSON.stringify({ url, port: 5729, pid: process.pid, startedAt: '' }));
    expect(text(await server.request(2, 'tools/call', log))).toContain(`${url}/logs?spec=demo&task=1`);
    await server.end();
  });

  describe('paths given to the agent', () => {
    it('point a git worktree at the main repository, and the templates exist', async () => {
      const { root, project, start } = createWorkspace();
      const git = (...args: string[]) => execFileSync('git', ['-C', project, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args]);
      git('init', '-q');
      git('commit', '-q', '--allow-empty', '-m', 'init');
      const worktree = join(root, 'worktree');
      git('worktree', 'add', '-q', worktree);

      const server = start([worktree]);
      await server.request(0, 'initialize', initialize('2025-06-18')[0].params);
      const prompt = promptText(await server.request(1, 'prompts/get', {
        name: 'create-spec', arguments: { specName: 'new', documentType: 'design' }
      }));
      expect(prompt).toContain(`- Project: ${agentPath(worktree)}\n`);
      expect(prompt).toContain(`- Workflow folder: ${agentPath(project)}/.spec-workflow\n`);

      mkdirSync(join(project, '.spec-workflow/specs/new'));
      const status = text(await server.request(2, 'tools/call', { name: 'spec-status', arguments: { specName: 'new', projectPath: worktree } }));
      const template = status.match(/otherwise (\S+template\.md)/)?.[1];
      expect(template).toBe(`${agentPath(project)}/.spec-workflow/templates/requirements-template.md`);
      expect(existsSync(template!)).toBe(true);

      for (const name of ['spec-workflow-guide', 'steering-guide']) {
        expect(text(await server.request(name.length, 'tools/call', { name }))).toContain(`${agentPath(project)}/.spec-workflow`);
      }

      const absolute = await server.request(3, 'tools/call', {
        name: 'approvals',
        arguments: {
          ...requestApproval.arguments,
          projectPath: worktree,
          filePath: `${agentPath(project)}/.spec-workflow/specs/demo/requirements.md`
        }
      });
      expect(absolute.result.isError).toBe(false);
      expect(text(absolute)).toContain('"filePath":".spec-workflow/specs/demo/requirements.md"');
      const outside = await server.request(4, 'tools/call', {
        name: 'approvals', arguments: { ...requestApproval.arguments, filePath: join(root, 'secret.md') }
      });
      expect(text(outside)).toContain('Security error');
      await server.end();
      expect(existsSync(join(worktree, '.spec-workflow'))).toBe(false);
    });

    it('are host paths in Docker, and host paths are accepted back', async () => {
      const { root, project, start } = createWorkspace();
      const server = start([project], {
        SPEC_WORKFLOW_HOST_PATH_PREFIX: '/Users/dev',
        SPEC_WORKFLOW_CONTAINER_PATH_PREFIX: root
      });
      await server.request(0, 'initialize', initialize('2025-06-18')[0].params);
      const host = '/Users/dev/project';
      const calls = [
        { name: 'spec-workflow-guide' },
        { name: 'steering-guide' },
        { name: 'spec-status', arguments: { specName: 'demo', projectPath: host } },
        { name: 'spec-status', arguments: { specName: 'missing' } },
        { name: 'approvals', arguments: { ...requestApproval.arguments, projectPath: host, filePath: `${host}/.spec-workflow/specs/demo/design.md` } },
        {
          name: 'log-implementation',
          arguments: {
            projectPath: host, specName: 'demo', taskId: '1', summary: 'x', filesModified: [], filesCreated: [],
            statistics: { linesAdded: 1, linesRemoved: 0 }, artifacts: {}
          }
        }
      ];
      for (const [index, call] of calls.entries()) {
        const answer = await server.request(index + 1, 'tools/call', call);
        expect(answer.result.isError).toBe(call.arguments?.specName === 'missing');
        expect(text(answer)).toContain(host);
        expect(text(answer).replaceAll('\\\\', '/')).not.toContain(agentPath(root));
      }
      for (const [index, name] of PROMPTS.entries()) {
        const args = { specName: 'demo', documentType: 'tasks', docType: 'tech' };
        const prompt = promptText(await server.request(index + 20, 'prompts/get', { name, arguments: args }));
        expect(prompt).toContain(`${host}/.spec-workflow`);
        expect(agentPath(prompt)).not.toContain(agentPath(root));
      }
      await server.end();
    });
  });
});

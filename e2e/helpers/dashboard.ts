import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const ENTRY = join(import.meta.dirname, '..', '..', 'dist', 'index.js');

/**
 * From a range of its own for each worker, below the ports that systems give away themselves. From those, two tests
 * can get the same one, because it is free again until the dashboard starts.
 */
export async function freePort(): Promise<number> {
  for (;;) {
    const port = 20_000 + Number(process.env.TEST_PARALLEL_INDEX ?? 0) * 1000 + Math.floor(Math.random() * 1000);
    const isFree = await new Promise<boolean>((resolve) => {
      const server = createServer().on('error', () => resolve(false)).listen(port, '127.0.0.1', () => server.close(() => resolve(true)));
    });
    if (isFree) return port;
  }
}

export interface StoredApproval {
  id: string;
  title: string;
  status: string;
  response?: string;
  comments?: { type: string; comment: string; selectedText?: string; startOffset?: number; endOffset?: number }[];
}

/** A dashboard with its own global folder. Nothing on this computer is read or changed. */
export class Dashboard {
  url = '';
  /** What the last start printed. */
  log = '';
  private child?: ChildProcess;
  private port = 0;

  private constructor(readonly root: string, readonly env: Record<string, string>, private args: string[], private readonly entry: string) {}

  static async create(env: Record<string, string> = {}, args: string[] = [], entry = ENTRY): Promise<Dashboard> {
    if (!existsSync(entry)) throw new Error('Run `npm run build` first. The tests use the built dashboard.');
    const root = await realpath(await mkdtemp(join(tmpdir(), 'specwf-e2e-')));
    await mkdir(join(root, 'home'));
    return new Dashboard(root, env, args, entry);
  }

  get home(): string {
    return join(this.root, 'home');
  }

  async start(args = this.args): Promise<void> {
    this.args = args;
    this.port ||= await freePort();
    this.url = `http://localhost:${this.port}`;
    const child = spawn(process.execPath, [this.entry, '--dashboard', '--no-open', '--port', String(this.port), ...this.args], {
      cwd: this.root,
      env: { ...process.env, SPEC_WORKFLOW_HOME: this.home, SPEC_WORKFLOW_RATE_LIMIT_ENABLED: 'false', ...this.env },
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    this.log = '';
    child.stderr.on('data', (chunk) => (this.log += chunk));
    this.child = child;
    // The page answers a moment before the last lines are printed, such as the link that sets the password
    for (let attempt = 0; attempt < 200; attempt++) {
      if (child.exitCode !== null) throw new Error(`The dashboard stopped:\n${this.log}`);
      const ready = await fetch(`${this.url}/api/test`).then((reply) => reply.ok, () => false);
      if (ready && this.log.includes('Press Ctrl+C to stop the dashboard')) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(`The dashboard did not start:\n${this.log}`);
  }

  /** Runs the command once, with the same folder. */
  run(args: string[], env: Record<string, string> = {}): { code: number | null; text: string } {
    const { status, stderr } = spawnSync(process.execPath, [this.entry, ...args], {
      cwd: this.root, env: { ...process.env, SPEC_WORKFLOW_HOME: this.home, ...this.env, ...env }, encoding: 'utf8', timeout: 20_000,
    });
    return { code: status, text: stderr };
  }

  signal(name: NodeJS.Signals): void {
    this.child!.kill(name);
  }

  async stop(): Promise<void> {
    const child = this.child;
    if (!child || child.exitCode !== null) return;
    const gone = new Promise((resolve) => child.once('exit', resolve));
    child.kill();
    await gone;
  }

  async dispose(): Promise<void> {
    await this.stop();
    await rm(this.root, { recursive: true, force: true, maxRetries: 5 });
  }

  /** Adds a project to the list. No agent is connected to it. */
  async addProject(name: string, headers: Record<string, string> = {}): Promise<string> {
    const reply = await fetch(`${this.url}/api/projects/add`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify({ projectPath: join(this.root, name) }),
    });
    return ((await reply.json()) as { projectId: string }).projectId;
  }

  path(project: string, ...parts: string[]): string {
    return join(this.root, project, '.spec-workflow', ...parts);
  }

  async write(project: string, file: string, content: string): Promise<void> {
    const target = this.path(project, ...file.split('/'));
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, content);
  }

  read(project: string, file: string): Promise<string> {
    return readFile(this.path(project, ...file.split('/')), 'utf8');
  }

  exists(project: string, file: string): Promise<boolean> {
    return stat(this.path(project, ...file.split('/'))).then(() => true, () => false);
  }

  /** Writes a request for approval, as the MCP tool does. */
  async requestApproval(project: string, { spec, doc, title, hoursAgo }: { spec: string; doc: string; title: string; hoursAgo: number }): Promise<string> {
    const id = `approval_${1_700_000_000_000 + Math.round(hoursAgo * 1000)}_${spec.replaceAll('-', '')}${doc}`;
    const steering = spec === 'steering';
    const filePath = steering ? `.spec-workflow/steering/${doc}.md` : `.spec-workflow/specs/${spec}/${doc}.md`;
    const approval = {
      id,
      title,
      filePath,
      type: 'document',
      status: 'pending',
      createdAt: new Date(Date.now() - hoursAgo * 3_600_000).toISOString(),
      category: steering ? 'steering' : 'spec',
      categoryName: spec,
    };
    await this.write(project, `approvals/${spec}/${id}.json`, JSON.stringify(approval, null, 2));
    return id;
  }

  async approval(project: string, spec: string): Promise<StoredApproval> {
    const dir = this.path(project, 'approvals', spec);
    const file = (await readdir(dir)).find((name) => name.endsWith('.json'));
    if (!file) throw new Error(`No approval in ${dir}`);
    return JSON.parse(await readFile(join(dir, file), 'utf8')) as StoredApproval;
  }
}

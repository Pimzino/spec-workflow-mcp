import { afterEach, beforeEach, expect, it } from 'vitest';
import { spawn } from 'child_process';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import ts from 'typescript';

const INITIALIZE = '{"jsonrpc":"2.0","id":7,"method":"initialize","params":{}}\n';
let dir: string;

beforeEach(async () => {
  dir = await fs.mkdtemp(join(tmpdir(), 'specwf-cli-'));
  const source = await fs.readFile(new URL('../cli.ts', import.meta.url), 'utf-8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } });
  await fs.writeFile(join(dir, 'package.json'), '{"type":"module"}');
  await fs.writeFile(join(dir, 'cli.js'), outputText);
  await fs.writeFile(join(dir, 'index.js'), 'setTimeout(() => { throw new Error("reported twice"); }, 20); throw new Error("a dependency cannot load");');
});

afterEach(() => fs.rm(dir, { recursive: true, force: true, maxRetries: 5 }));

function run(nodeVersion: string, args: string[] = []): Promise<{ code: number | null; stdout: string; stderr: string }> {
  const fakeVersion = `Object.defineProperty(process.versions, 'node', { value: '${nodeVersion}' })`;
  const child = spawn(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(fakeVersion)}`, join(dir, 'cli.js'), ...args]);
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', chunk => (stdout += chunk));
  child.stderr.on('data', chunk => (stderr += chunk));
  child.stdin.on('error', () => {});
  // Later than the second error
  setTimeout(() => child.stdin.write(INITIALIZE), 300);
  return new Promise(resolve => child.on('close', code => resolve({ code, stdout, stderr })));
}

it('tells MCP clients which Node.js version is needed', async () => {
  const { code, stdout, stderr } = await run('20.18.0');
  expect(JSON.parse(stdout)).toMatchObject({ jsonrpc: '2.0', id: 7, error: { message: expect.stringContaining('needs Node.js 26 or newer, but this is 20.18.0') } });
  expect(stderr).toContain('needs Node.js 26');
  expect(code).toBe(1);
});

it('prints the same reason when the dashboard is started', async () => {
  const { code, stdout, stderr } = await run('20.18.0', ['--dashboard']);
  expect(stdout).toBe('');
  expect(stderr).toContain('needs Node.js 26');
  expect(code).toBe(1);
});

it('does not hide other errors on a supported version', async () => {
  const { code, stderr } = await run('26.0.0');
  expect(stderr).toContain('a dependency cannot load');
  expect(code).not.toBe(0);
});

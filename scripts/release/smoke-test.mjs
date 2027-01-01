#!/usr/bin/env node
// Usage: node smoke-test.mjs <file.tgz>
// Installs the packed tarball in an empty folder, then starts the MCP server and the dashboard from it.
import assert from 'node:assert/strict';
import { execSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, delimiter, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const tarball = resolve(process.argv[2]);
const root = mkdtempSync(join(tmpdir(), 'smoke-test-'));
const project = join(root, 'project');
const env = { ...process.env, SPEC_WORKFLOW_HOME: join(root, 'home') };

async function freePort() {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  server.close();
  await once(server, 'close');
  return port;
}

let dashboard;
try {
  mkdirSync(project);
  mkdirSync(env.SPEC_WORKFLOW_HOME);
  writeFileSync(join(root, 'package.json'), '{"private":true}');
  execSync(`npm install --no-audit --no-fund "${tarball}"`, { cwd: root, stdio: 'inherit' });

  // Every other package makes the first start slower, on Windows by much
  const installed = readdirSync(join(root, 'node_modules'), { recursive: true }).filter((name) => basename(name) === 'package.json');
  assert.deepEqual(installed, [join('@pimzino', 'spec-workflow-mcp', 'package.json')], 'npm installed more than our package');

  const bin = join(root, 'node_modules', '.bin', process.platform === 'win32' ? 'spec-workflow-mcp.cmd' : 'spec-workflow-mcp');
  const client = new Client({ name: 'smoke-test', version: '1.0.0' });
  await client.connect(new StdioClientTransport({ command: bin, args: [project], cwd: root, env, stderr: 'inherit' }));
  const { tools } = await client.listTools();
  await client.close();
  assert.ok(tools.length > 0, 'tools/list returned no tools');
  console.log(`MCP server answered with ${tools.length} tools`);

  const port = await freePort();
  const entry = join(root, 'node_modules', '@pimzino', 'spec-workflow-mcp', 'dist', 'index.js');
  const linux = process.platform === 'linux';
  const opened = join(root, 'opened');
  if (linux) {
    // On Linux, our package brings the script that opens the browser. The one of the system must not stand in for it.
    mkdirSync(join(root, 'bin'));
    writeFileSync(join(root, 'bin', 'xdg-open'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    writeFileSync(join(root, 'bin', 'browser'), `#!/bin/sh\nprintf %s "$1" > "${opened}"\n`, { mode: 0o755 });
    Object.assign(env, { PATH: `${join(root, 'bin')}${delimiter}${env.PATH}`, BROWSER: join(root, 'bin', 'browser') });
  }
  dashboard = spawn(process.execPath, [entry, '--dashboard', ...(linux ? [] : ['--no-open']), '--port', String(port)], { cwd: root, env, stdio: 'inherit' });
  let response;
  for (let attempt = 0; attempt < 60 && !response; attempt++) {
    assert.equal(dashboard.exitCode, null, 'The dashboard stopped');
    response = await fetch(`http://localhost:${port}/api/test`).catch(() => sleep(500));
  }
  assert.ok(response?.ok, 'The dashboard did not answer /api/test');
  assert.ok((await response.json()).message);
  const page = await fetch(`http://localhost:${port}/`);
  assert.match(await page.text(), /<script[^>]+src=/, 'The dashboard page is missing');
  console.log('Dashboard answered /api/test and served its page');
  if (linux) {
    for (let attempt = 0; attempt < 20 && !existsSync(opened); attempt++) await sleep(500);
    assert.equal(readFileSync(opened, 'utf8'), `http://localhost:${port}`);
    console.log('Dashboard opened the browser');
  }

  const overHttp = new Client({ name: 'smoke-test', version: '1.0.0' });
  await overHttp.connect(new StreamableHTTPClientTransport(new URL(`http://localhost:${port}/mcp`)));
  const status = await overHttp.callTool({ name: 'spec-workflow-guide', arguments: { projectPath: project } });
  await overHttp.close();
  assert.ok(!status.isError, `The call over HTTP failed: ${JSON.stringify(status)}`);
  console.log('MCP server answered over HTTP');
} finally {
  if (dashboard && dashboard.exitCode === null) {
    dashboard.kill();
    await once(dashboard, 'exit');
  }
  rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}

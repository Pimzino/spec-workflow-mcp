#!/usr/bin/env node
// Runs before anything else is loaded, so that an old Node.js version gets an explanation
// instead of a crash inside a dependency. Do not add static imports here.

const args = process.argv.slice(2);

try {
  const { main } = await import('./index.js');
  await main();
} catch (error) {
  const version = process.versions.node;
  if (Number.parseInt(version, 10) >= 26) throw error;
  explain(`Spec Workflow needs Node.js 26 or newer, but this is ${version}. Update Node.js from https://nodejs.org, then restart your AI tool.`, error);
}

function explain(message: string, error: unknown): void {
  // Old versions report the failed import a second time, which would end the process before the answer is sent
  process.on('uncaughtException', () => {});
  console.error(`${message}\n`, error);
  process.exitCode = 1;
  if (args.includes('--dashboard') || process.stdin.isTTY) return;

  // MCP clients hide stderr and only show "Connection closed", so answer the first request with the reason
  let input = '';
  process.stdin.setEncoding('utf8').on('data', chunk => {
    input += chunk;
    const end = input.indexOf('\n');
    if (end === -1) return;
    let id: unknown = null;
    try {
      id = JSON.parse(input.slice(0, end)).id ?? null;
    } catch {
      // Not JSON: answer without an id
    }
    process.stdin.destroy();
    process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32603, message } })}\n`);
  });
}

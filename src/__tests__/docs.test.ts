import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { fileURLToPath } from 'url';
import { describe, expect, it } from 'vitest';
import { listPrompts } from '../prompts/index.js';
import { listTools } from '../tools/index.js';

const root = fileURLToPath(new URL('../..', import.meta.url));
const read = (path: string) => readFileSync(join(root, path), 'utf-8').replace(/\r\n/g, '\n');
const find = (text: string, pattern: RegExp) => [...new Set([...text.matchAll(pattern)].map(match => match[1] ?? match[2]))].sort();

/** Everything that runs on the user's computer. The UI runs in the browser and has no environment. */
const serverCode = readdirSync(join(root, 'src'), { recursive: true, encoding: 'utf-8' })
  .filter(file => file.endsWith('.ts') && !/dashboard_frontend|__tests__/.test(file))
  .map(file => read(join('src', file)))
  .join('\n');

describe('docs/CONFIGURATION.md', () => {
  const doc = read('docs/CONFIGURATION.md');

  it('lists exactly the environment variables the code reads', () => {
    // Read directly, or by a name in quotes such as envFlag('SPEC_WORKFLOW_CORS_ENABLED')
    const inCode = find(serverCode, /process\.env\.([A-Z][A-Z_]+)|'(SPEC_WORKFLOW_[A-Z_]+)'/g).filter(name => name !== 'NODE_ENV');
    expect(inCode).toContain('SPEC_WORKFLOW_HOME');
    expect(find(doc, /^\| `([A-Z][A-Z_]+)` \|/gm)).toEqual(inCode);
    expect(find(doc, /\b(SPEC_WORKFLOW_[A-Z_]+)\b/g)).toEqual(inCode);
  });

  it('lists exactly the options the command accepts', () => {
    const inCode = ['help', ...find(read('src/index.ts'), /^\s+'?([a-z-]+)'?: \{ type: '(?:boolean|string)'/gm)].sort();
    expect(inCode).toContain('dashboard');
    expect(find(doc, /^\| `--([a-z-]+)[ `]/gm)).toEqual(inCode);
    expect(find(doc, /(?<![\w-])--([a-z][a-z-]+)/g)).toEqual(inCode);
  });
});

describe('docs/TOOLS-REFERENCE.md', () => {
  const [tools, prompts] = read('docs/TOOLS-REFERENCE.md').split(/^## Tools$/m)[1].split(/^## Prompts$/m);

  it('describes exactly the tools and their arguments', () => {
    const inDocs = Object.fromEntries(tools.split(/^### /m).slice(1).map(section => [
      section.match(/^`(.+)`/)?.[1],
      find(section, /^\| `(\w+)` \| (?:yes|no|for )/gm)
    ]));
    const inCode = Object.fromEntries(listTools().map(tool => [tool.name, Object.keys(tool.inputSchema.properties ?? {}).sort()]));
    expect(inDocs).toEqual(inCode);
  });

  it('lists exactly the prompts and their arguments', () => {
    const inDocs = Object.fromEntries([...prompts.matchAll(/^\| `([\w-]+)` \| (.*?) \|/gm)].map(([, name, args]) => [
      name,
      // Allowed values are in brackets and are not arguments
      find(args.replace(/\(.*?\)/g, ''), /`(\w+)`/g)
    ]));
    const inCode = Object.fromEntries(listPrompts().map(prompt => [prompt.name, (prompt.arguments ?? []).map(({ name }) => name).sort()]));
    expect(inDocs).toEqual(inCode);
  });
});

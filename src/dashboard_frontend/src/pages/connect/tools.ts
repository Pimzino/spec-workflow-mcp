import guide from '../../../../../docs/CLIENTS.md?raw';

interface Tool {
  id: string;
  name: string;
  /** Where the setup goes. A panel is a page in the settings of the tool, and has steps of its own. */
  kind: 'command' | 'file' | 'panel' | 'stdio';
  /** What the setup is, above its text: the name of a file, or the format. */
  caption: string;
  setup: string;
  docs: string;
}

const KINDS: Record<string, Tool['kind']> = { 'claude-code': 'command', 'claude-desktop': 'stdio', 'augment-code': 'panel', trae: 'panel' };

/** Fails loudly when the guide loses a part that is needed here. e2e/connect.spec.ts opens every tool. */
function find(text: string, pattern: RegExp): string {
  const found = pattern.exec(text)?.[1];
  if (!found) throw new Error(`docs/CLIENTS.md has no ${pattern} in: ${text.slice(0, 80)}`);
  return found;
}

const CODE = /^```\w+\n([\s\S]*?)\n```$/m;
const JSON_CODE = /^```json\n([\s\S]*?)\n```$/m;
const [, http = '', stdio = ''] = guide.split(/^## /m);
const [generic = '', ...sections] = http.split(/^### /m);

/** The guide is the only source of the setups. The page adds the address and the language. */
export const TOOLS = sections.map((section): Tool => {
  const name = find(section, /^(.+)/);
  const id = name.toLowerCase().replaceAll(' ', '-');
  const kind = KINDS[id] ?? 'file';
  return {
    id,
    name,
    kind,
    caption: kind === 'panel' ? 'JSON' : find(kind === 'stdio' ? find(stdio, new RegExp(`^### ${name}\n([^#]+)`, 'm')) : section, /`([^`\n]+)`/),
    setup: find(kind === 'stdio' ? stdio : CODE.test(section) ? section : generic, kind === 'stdio' ? JSON_CODE : CODE),
    docs: find(section, /\]\((https:[^)]+)\)\s*$/),
  };
});

export const withAddress = (setup: string) => setup.replace('http://localhost:5000/mcp', `${window.location.origin}/mcp`);

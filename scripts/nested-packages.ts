import { existsSync, readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

const PACKAGE = /node_modules\/(?:\.pnpm\/[^/]+\/node_modules\/)?((?:@[\w.-]+\/)?[\w.-]+)\//g;

/** Some packages ship files with other packages already inside. Vite does not list those, but source maps and comments name them. */
export const nestedPackages: Plugin = {
  name: 'nested-packages',
  generateBundle(_, bundle) {
    const nested: Record<string, string> = {};
    for (const file of Object.values(bundle)) {
      for (const id of file.type === 'chunk' ? file.moduleIds : []) {
        if (!id.includes('/node_modules/')) continue;
        const path = id.replace(/^\0|\?.*$/g, '');
        const comments = readFileSync(path, 'utf8').match(/^\s*\/\/.*node_modules\/.*$/gm) ?? [];
        const sources: string[] = existsSync(`${path}.map`) ? JSON.parse(readFileSync(`${path}.map`, 'utf8')).sources : [];
        for (const [, name] of [...comments, ...sources].join('\n').matchAll(PACKAGE)) nested[name!] = path;
      }
    }
    this.emitFile({ type: 'asset', fileName: 'nested.json', source: JSON.stringify(nested) });
  },
};

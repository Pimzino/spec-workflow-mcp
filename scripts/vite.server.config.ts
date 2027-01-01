import assert from 'node:assert/strict';
import { defineConfig, type Plugin } from 'vite';
import { nestedPackages } from './nested-packages';

/** These load the rest when they know what to start. */
const STARTERS = /\/src\/(cli|index|login|start-at-login)\.ts$/;

/**
 * An update replaces the files while the server runs, so it must not load one later. Our code follows that by itself.
 * better-auth does not: it loads the code for the database when somebody turns the login on.
 */
const loadAtStart: Plugin = {
  name: 'load-at-start',
  async transform(code, id) {
    if (STARTERS.test(id)) return;
    const imports: string[] = [];
    for (const [late, path] of code.matchAll(/(?<=await )import\(\s*["']([^"']+)["']\s*\)/g)) {
      const target = await this.resolve(path, id);
      if (!target || target.external) continue;
      const name = `loadedAtStart${imports.length}`;
      imports.push(`import * as ${name} from ${JSON.stringify(path)};`);
      code = code.replace(late, `Promise.resolve(${name})`);
    }
    return { code: `${imports.join(' ')}${code}`, map: null };
  },
  generateBundle(_, bundle) {
    for (const file of Object.values(bundle)) {
      if (file.type !== 'chunk' || !file.isDynamicEntry) continue;
      const late = this.getModuleInfo(file.facadeModuleId!)!.dynamicImporters.filter((id) => !STARTERS.test(id));
      assert.deepEqual(late, [], `${file.facadeModuleId} is loaded late`);
    }
  },
};

// Packs the server and the packages it uses into a few files. npm then has almost nothing to unpack.
export default defineConfig({
  publicDir: false,
  plugins: [loadAtStart, nestedPackages],
  ssr: { noExternal: true },
  build: {
    ssr: true,
    target: 'node26',
    outDir: 'dist',
    emptyOutDir: false,
    minify: false,
    license: { fileName: 'licenses.json' },
    rolldownOptions: {
      input: ['src/cli.ts', 'src/index.ts', 'src/login.ts'],
      output: { entryFileNames: '[name].js', chunkFileNames: '[name]-[hash].js' },
    },
  },
});

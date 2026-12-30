// Builds the extension and its page into dist/. Options: --production, --watch
import { cp, rm } from 'node:fs/promises';
import esbuild from 'esbuild';

const production = process.argv.includes('--production');
const shared = { bundle: true, minify: production, sourcemap: !production, logLevel: 'info' };

const builds = [
  { ...shared, entryPoints: ['src/extension.ts'], outfile: 'dist/extension.js', platform: 'node', target: 'node20', format: 'cjs', external: ['vscode'], inject: ['src/host/console.ts'] },
  {
    ...shared,
    entryPoints: ['src/webview/main.tsx'],
    outdir: 'dist/webview',
    platform: 'browser',
    target: 'chrome130',
    jsx: 'automatic',
    loader: { '.ttf': 'file' },
    assetNames: '[name]',
    define: { 'process.env.NODE_ENV': production ? '"production"' : '"development"' },
  },
];

await rm('dist', { recursive: true, force: true });
await cp('sounds', 'dist/webview/sounds', { recursive: true });
if (process.argv.includes('--watch')) for (const build of builds) await (await esbuild.context(build)).watch();
else await Promise.all(builds.map((build) => esbuild.build(build)));

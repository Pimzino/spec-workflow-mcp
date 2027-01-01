import { defineConfig } from 'vite';

// Packs the server and the packages it uses into a few files. npm then has almost nothing to unpack.
export default defineConfig({
  publicDir: false,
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

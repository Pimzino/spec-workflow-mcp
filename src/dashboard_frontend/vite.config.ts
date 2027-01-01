import { defineConfig } from 'vite';
import { fileURLToPath } from 'url';
import { dirname } from 'path';
import react from '@vitejs/plugin-react';
import { nestedPackages } from '../../scripts/nested-packages';

// Dashboard port - matches DEFAULT_DASHBOARD_PORT in security-utils.ts
// Can be overridden via VITE_DASHBOARD_PORT environment variable
const dashboardPort = process.env.VITE_DASHBOARD_PORT || '5000';

// Dynamically import Tailwind CSS v4 plugin
async function createConfig() {
  const { default: tailwindcss } = await import('@tailwindcss/vite');

  return {
    plugins: [react(), tailwindcss(), nestedPackages],
    // Ensure Vite resolves index.html relative to this config file
    root: dirname(fileURLToPath(new URL(import.meta.url))),
    base: '/',
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      license: { fileName: 'licenses.json' },
      assetsInlineLimit: 0, // the CSP allows fonts and scripts only as files
    },
    server: {
      fs: { allow: ['.', '../../docs', '../../node_modules'] }, // the Connect page shows docs/CLIENTS.md
      proxy: {
        '/api': {
          target: `http://localhost:${dashboardPort}`,
          changeOrigin: true,
          headers: { origin: `http://localhost:${dashboardPort}` },
        },
        '/ws': {
          target: `ws://localhost:${dashboardPort}`,
          ws: true,
          changeOrigin: true,
          headers: { origin: `http://localhost:${dashboardPort}` },
        },
      },
    },
  };
}

export default defineConfig(createConfig());



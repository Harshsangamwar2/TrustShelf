import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
// Preview build: swaps the Supabase client for an in-memory demo backend. Not used for production.
export default defineConfig({
  plugins: [react(), { name: 'demo-api', enforce: 'pre', resolveId(id, importer) { if (/data\/api\.js$/.test(id)) return path.resolve('src/data/api.demo.js'); return null; } }],
  define: { 'import.meta.env.VITE_DEMO': 'true' },
    build: { outDir: 'dist-demo', assetsInlineLimit: 100000000, cssCodeSplit: false, rollupOptions: { input: 'demo.html', output: { inlineDynamicImports: true } }, chunkSizeWarningLimit: 4000 },
});

import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    outDir: 'dist/client',
    target: 'es2022',
    chunkSizeWarningLimit: 1500,
  },
  server: {
    proxy: { '/api': { target: 'http://127.0.0.1:8787', ws: true } },
  },
});

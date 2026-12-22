import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    outDir: 'dist/client',
    target: 'es2022',
    cssMinify: false, // the minifier folds font-stretch: 92% into the font shorthand, which browsers reject
    chunkSizeWarningLimit: 1500,
  },
  server: {
    proxy: { '/api': { target: 'http://127.0.0.1:8787', ws: true } },
  },
});

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The browser-only build for the live demo: the real pages with a stand-in for the server.
export default defineConfig({
  root: 'demo',
  base: './',
  plugins: [react()],
  build: { outDir: '../dist-demo', emptyOutDir: true },
});

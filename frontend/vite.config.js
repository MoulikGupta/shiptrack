import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // Same relative /api URLs work here and behind Nginx later (ARCHITECTURE.md §7.3).
    // The browser tests (A-07) point it at their own API on another port.
    // changeOrigin: false keeps the browser's Host header, so the API's CSRF check (Origin must match
    // Host, A-11) sees the page's own address — as it will behind Nginx (proxy_set_header Host $host).
    proxy: { '/api': { target: process.env.API_PROXY_TARGET ?? 'http://localhost:4000', changeOrigin: false } },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./tests/setup.js'],
    include: ['tests/**/*.test.{js,jsx}'],
  },
});

import type { IncomingMessage, ServerResponse } from 'node:http';
import { defineConfig } from 'vite';

const FRONTEND_PORT = 5290;
const BACKEND_PORT = Number(process.env.FORMCRAFT_BACKEND_PORT) || 8290;

const proxy = {
  '/api': {
    target: `http://127.0.0.1:${BACKEND_PORT}`,
    changeOrigin: true,
    ws: true,
    configure: (server: { on: (event: 'proxyRes', fn: (upstream: IncomingMessage, req: IncomingMessage, res: ServerResponse) => void) => unknown }) => {
      server.on('proxyRes', (upstream, _req, res) => {
        upstream.on('close', () => {
          if (!upstream.complete) res.destroy();
        });
      });
    },
  },
};

export default defineConfig({
  root: '.',
  publicDir: 'public',
  server: {
    port: FRONTEND_PORT,
    host: false,
    strictPort: true,
    proxy,
  },
  preview: {
    port: FRONTEND_PORT + 1,
    host: false,
    strictPort: true,
    proxy,
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    target: 'es2022',
    chunkSizeWarningLimit: 1200,
  },
});

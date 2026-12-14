import { defineConfig } from 'vite';

// The browser talks to /api; Vite forwards it to the bet server (no CORS needed).
// Change the target if your SlipCreateServer listens elsewhere.
const proxy = {
  '/api': {
    target: 'http://127.0.0.1:8765',
    changeOrigin: true,
    rewrite: (path: string): string => path.replace(/^\/api/, ''),
  },
};

export default defineConfig({ server: { proxy }, preview: { proxy } });

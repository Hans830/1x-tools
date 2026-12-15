import { defineConfig } from 'vite';

// The browser talks to /api; Vite forwards the same path to the API service.
const proxy = {
  '/api': {
    target: 'http://127.0.0.1:8765',
    changeOrigin: true,
  },
};

export default defineConfig({ server: { proxy }, preview: { proxy } });

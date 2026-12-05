import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const workerTarget = process.env.VITE_WORKER_URL || `http://127.0.0.1:${process.env.WORKER_PORT || '8787'}`;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 3000,
    proxy: {
      '/api': {
        target: workerTarget,
        changeOrigin: true,
        xfwd: true,
        ws: true,
      },
      '/health': {
        target: workerTarget,
        changeOrigin: true,
        xfwd: true,
      },
    },
  },
});

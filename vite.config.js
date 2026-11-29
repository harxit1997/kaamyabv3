import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The React app lives in web/. In development Vite proxies /api to the Express server on :3000.
// In production the Express server serves web/dist directly, so there is only one port.
export default defineConfig({
  root: 'web',
  plugins: [react()],
  build: { outDir: 'dist', emptyOutDir: true },
  server: {
    port: 5173,
    proxy: { '/api': { target: 'http://localhost:3000', ws: true } }, // ws: the realtime call socket
  },
});

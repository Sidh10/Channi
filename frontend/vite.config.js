import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // 127.0.0.1, where the API listens by default (decisions.md D32).
    proxy: { '/api': 'http://127.0.0.1:4000' },
  },
});

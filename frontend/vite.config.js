import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Read env variables from the root .env, not frontend/.env
  envDir: '..',
  server: {
    // In dev, send /api calls to the Express server
    proxy: { '/api': 'http://localhost:3001' },
  },
});

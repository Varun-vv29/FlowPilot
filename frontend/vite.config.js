import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Read env variables (VITE_USE_MOCKS) from the root .env, not frontend/.env
  envDir: '..',
  server: {
    // In dev, send /api calls to the Express server
    proxy: { '/api': 'http://localhost:3001' },
    // Let the dev server read ../mocks/*.json (outside frontend/)
    fs: { allow: ['..'] },
  },
});

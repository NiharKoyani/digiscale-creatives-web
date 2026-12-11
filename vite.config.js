import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const apiServer = `http://localhost:${env.PORT || '4173'}`;

  return {
    plugins: [react()],
    server: { proxy: { '/api': apiServer, '/uploads': apiServer } }
  };
});

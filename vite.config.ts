import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  // 允许同一局域网内的手机访问开发服务器
  server: {
    host: true,
    // 接口由服务端（npm run dev:server）提供
    proxy: { '/api': 'http://localhost:8790' },
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
});

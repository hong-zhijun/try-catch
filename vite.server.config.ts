import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';

// 服务端构建：server/main.ts、server/admin.ts → dist-server/*.js（ESM，Node 22）。
// src/ 里的代码（如 src/core/clock.ts）打进包里；node_modules 里的包（better-sqlite3）保持外部引用。
export default defineConfig({
  publicDir: false,
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  ssr: {
    external: ['better-sqlite3'],
  },
  build: {
    ssr: true,
    target: 'node22',
    outDir: 'dist-server',
    emptyOutDir: true,
    rolldownOptions: {
      input: {
        main: fileURLToPath(new URL('./server/main.ts', import.meta.url)),
        admin: fileURLToPath(new URL('./server/admin.ts', import.meta.url)),
      },
      output: {
        format: 'es',
        entryFileNames: '[name].js',
      },
    },
  },
});

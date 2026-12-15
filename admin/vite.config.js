import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  plugins: [vue()],
  // 构建产物直接产出到后端可挂载的目录
  base: '/admin/',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
  server: {
    port: 5174,
    proxy: {
      '/api': { target: 'http://localhost:3100', changeOrigin: true },
      '/static': { target: 'http://localhost:3100', changeOrigin: true },
      '/uploads': { target: 'http://localhost:3100', changeOrigin: true },
    },
  },
});

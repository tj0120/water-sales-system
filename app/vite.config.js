import { defineConfig } from 'vite';
import path from 'node:path';
import uni from '@dcloudio/vite-plugin-uni';

export default defineConfig({
  plugins: [uni()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  server: {
    port: 5173,
    proxy: {
      // H5 开发时把接口与静态资源代理到本地后端，避免跨域
      '/api': { target: 'http://localhost:3100', changeOrigin: true },
      '/static': { target: 'http://localhost:3100', changeOrigin: true },
      '/uploads': { target: 'http://localhost:3100', changeOrigin: true },
    },
  },
});

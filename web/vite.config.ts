import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// `vite` 始终从仓库根目录启动（见 package.json scripts），
// 所以这里用相对路径即可，不依赖 node 内置模块。
export default defineConfig({
  root: 'web',
  plugins: [react()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': 'http://127.0.0.1:8787',
    },
    fs: {
      // 允许读取 root 上一级的 shared/ 目录（前后端共享的纯函数）
      allow: ['..'],
    },
  },
});

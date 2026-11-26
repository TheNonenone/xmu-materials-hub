import { defineConfig } from 'vitest/config';

export default defineConfig({
  // 测试文件在根 tsconfig 下没有 JSX 设置，这里显式用自动运行时
  esbuild: { jsx: 'automatic' },
  test: {
    include: ['tests/**/*.test.{ts,tsx}'],
    environment: 'node',
  },
});

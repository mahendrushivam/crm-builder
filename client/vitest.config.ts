import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['src/test/setup.ts'],
    // antd + jsdom is CPU-heavy; under parallel load (and on CI runners) shorter limits were flaky.
    testTimeout: 60_000,
    // Reset mock call history between tests (implementations are kept), so assertions about
    // calls can't be satisfied by an earlier test.
    clearMocks: true,
  },
});

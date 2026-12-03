import { defineConfig } from 'vitest/config';

const TEST_DATABASE_URL = 'postgresql://crm:crm_password@localhost:5432/crm_builder_test';
const TEST_ENV = {
  DATABASE_URL: TEST_DATABASE_URL,
  JWT_SECRET: 'test-secret',
  UPLOAD_DIR: './uploads-test',
  CLIENT_ORIGIN: 'http://localhost:5173',
  MAIL_TRANSPORT: 'memory',
  APP_BASE_URL: 'http://app.test',
};

Object.assign(process.env, TEST_ENV);

export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    // `npm run build` compiles the tests into dist/ too; never run those copies.
    exclude: ['**/node_modules/**', 'dist/**'],
    fileParallelism: false,
    globalSetup: ['src/test/globalSetup.ts'],
    setupFiles: ['src/test/setup.ts'],
    env: TEST_ENV,
  },
});

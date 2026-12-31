import { defineConfig } from '@playwright/test';

/** GPU のない環境でも動くように、WebGL 2 をソフトウェアで描く */
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  workers: process.env.CI ? 2 : 3,
  fullyParallel: true,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:4173/',
    viewport: { width: 320, height: 180 },
    launchOptions: {
      executablePath: process.env.CHROMIUM_PATH || undefined,
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    },
  },
  webServer: { command: 'npx vite preview --host 127.0.0.1 --port 4173 --strictPort', url: 'http://127.0.0.1:4173/', reuseExistingServer: !process.env.CI },
});

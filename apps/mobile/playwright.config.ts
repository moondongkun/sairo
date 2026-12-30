import { defineConfig, devices } from '@playwright/test';

// 이 컴퓨터에 있는 Chrome으로 돌릴 수 있다. CI는 Playwright의 Chromium을 쓴다.
const channel = process.env.CI ? undefined : 'chrome';

export default defineConfig({
  testDir: 'e2e',
  // CI 컴퓨터는 실행마다 속도가 두 배 넘게 다르다. 앱의 빠르기는 meet.spec.ts에서 따로 잰다.
  timeout: process.env.CI ? 180_000 : 60_000,
  expect: { timeout: process.env.CI ? 15_000 : 5_000 },
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: 'http://localhost:4173', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [
    { name: 'phone', use: { ...devices['Pixel 7'], channel } },
    { name: 'desktop', use: { ...devices['Desktop Chrome'], channel }, testMatch: /layout/ },
  ],
  webServer: { command: 'npm run build && npx vite preview --port 4173 --strictPort', url: 'http://localhost:4173', timeout: 120_000, reuseExistingServer: !process.env.CI },
});

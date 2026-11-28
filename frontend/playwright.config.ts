import { defineConfig, devices } from '@playwright/test';

const deployedUrl = process.env.PLAYWRIGHT_BASE_URL;
const port = process.env.PLAYWRIGHT_PORT ?? '3000';
const baseURL = deployedUrl ?? `http://localhost:${port}`;
export default defineConfig({
  testDir: './tests',
  use: { baseURL },
  webServer: deployedUrl ? undefined : {
    command: `npm run dev -- --hostname localhost --port ${port}`,
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 90_000,
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
});

import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  timeout: 60000,
  // 所有用例共用同一个 server 与 SQLite 单库：串行执行，避免资产/任务计数互相干扰
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  use: { baseURL: "http://localhost:5173", trace: "retain-on-failure" },
  webServer: {
    command: "pnpm -w dev",
    url: "http://localhost:5173",
    reuseExistingServer: !process.env.CI,
    timeout: 90000,
    // E2E 永远走 mock：dotenv 不覆盖已存在的环境变量（真实链路留给手动自测）
    env: { ...process.env, CASSETTE_MODE: "off" },
  },
});

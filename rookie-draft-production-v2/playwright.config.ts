// Browser tests: run the real built site locally with made-up data (see e2e/fixtures.ts).
// Every /api call except sign-in is answered by the test itself, so tests never touch the real database.
import { defineConfig, devices } from "@playwright/test";

const PORT = 3210;
export const E2E_PASSWORD = "e2e-test-password";

export default defineConfig({
  testDir: "./e2e",
  timeout: 45_000,
  expect: { timeout: 10_000 },
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    launchOptions: process.env.PW_CHROME ? { executablePath: process.env.PW_CHROME } : {},
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] }, testIgnore: /mobile\.spec\.ts/ },
    {
      name: "iphone",
      use: { ...devices["iPhone 14 Pro Max"], browserName: "chromium" },
      testMatch: /mobile\.spec\.ts/,
    },
  ],
  webServer: {
    command: `npx next start -p ${PORT}`,
    url: `http://127.0.0.1:${PORT}/admin`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: {
      ROOKIE_DRAFT_ADMIN_PASSWORD: E2E_PASSWORD,
      ROOKIE_DRAFT_AUTH_SECRET: "e2e-test-secret-not-used-anywhere-else-0123456789",
    },
  },
});

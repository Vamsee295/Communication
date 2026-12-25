import { defineConfig, devices } from "@playwright/test";

const PORT = 4173;
const chrome = { ...devices["Desktop Chrome"], channel: "chrome" };

export default defineConfig({
  testDir: "./tests/browser",
  timeout: 60_000,
  expect: { timeout: 20_000 },
  fullyParallel: true,
  workers: 4,
  reporter: [["list"]],
  outputDir: "test-results",
  webServer: {
    command: `npm run dev -- --host 127.0.0.1 --port ${PORT} --strictPort`,
    url: `http://127.0.0.1:${PORT}/auth`,
    timeout: 120_000,
    reuseExistingServer: false,
    env: {
      // Addresses that don't exist, so a request the fake backend misses can't reach real data.
      SUPABASE_URL: "https://test.supabase.invalid",
      VITE_SUPABASE_URL: "https://test.supabase.invalid",
      SUPABASE_PUBLISHABLE_KEY: "test-key",
      VITE_SUPABASE_PUBLISHABLE_KEY: "test-key",
      DATABASE_URL: "postgresql://nobody@db.invalid/none",
      DATABASE_URL_UNPOOLED: "postgresql://nobody@db.invalid/none",
      // Keeps out of the way of a dev server that's already running.
      GHOSTLINE_VITE_CACHE: "node_modules/.vite-browser-tests",
    },
  },
  use: { baseURL: `http://127.0.0.1:${PORT}`, trace: "retain-on-failure" },
  projects: [
    { name: "desktop", testMatch: "app/**/*.spec.ts", testIgnore: "**/phone.spec.ts", use: chrome },
    {
      name: "phone",
      testMatch: "app/phone.spec.ts",
      use: { ...chrome, viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true },
    },
    // Needs @open-e2ee/signal-protocol-sdk, which isn't installed. Run with --project=chromium etc.
    { name: "chromium", testMatch: "e2ee-browser.spec.ts", use: { ...devices["Desktop Chrome"] } },
    { name: "firefox", testMatch: "e2ee-browser.spec.ts", use: { ...devices["Desktop Firefox"] } },
    { name: "webkit", testMatch: "e2ee-browser.spec.ts", use: { ...devices["Desktop Safari"] } },
  ],
});

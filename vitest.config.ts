import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    // Only this project's tests: without it, packages and old worktrees get swept in too.
    include: ["tests/unit/**/*.test.ts"],
    // Blocks every network connection. The made-up addresses below are a second safeguard.
    setupFiles: ["tests/unit/setup.ts"],
    env: {
      DATABASE_URL: "postgresql://nobody@db.invalid/none",
      SUPABASE_URL: "https://test.supabase.invalid",
      SUPABASE_PUBLISHABLE_KEY: "test-key",
      VITE_SUPABASE_URL: "https://test.supabase.invalid",
      VITE_SUPABASE_PUBLISHABLE_KEY: "test-key",
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "@open-e2ee/signal-protocol-sdk/local/store/memory": path.resolve(__dirname, "./tests/mocks/open-e2ee.ts"),
      "@open-e2ee/signal-protocol-sdk/remote/relay/memory": path.resolve(__dirname, "./tests/mocks/open-e2ee.ts"),
      "@open-e2ee/signal-protocol-sdk/local/store/web": path.resolve(__dirname, "./tests/mocks/open-e2ee.ts"),
      "@open-e2ee/signal-protocol-sdk/remote/relay": path.resolve(__dirname, "./tests/mocks/open-e2ee.ts"),
      "@open-e2ee/signal-protocol-sdk": path.resolve(__dirname, "./tests/mocks/open-e2ee.ts"),
    },
  },
});


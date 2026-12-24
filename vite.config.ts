// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";

export default defineConfig({
  // Browser tests run their own server; a separate cache keeps it from disturbing yours.
  ...(process.env.GHOSTLINE_VITE_CACHE ? { vite: { cacheDir: process.env.GHOSTLINE_VITE_CACHE } } : {}),
  nitro: {
    // Nitro regenerates .output/server/wrangler.json during every production build.
    // Keep Worker bindings here; never edit generated output.
    cloudflare: {
      wrangler: {
        r2_buckets: [{ binding: "R2_ATTACHMENTS", bucket_name: "ghostline-attachments-prod" }],
      },
    } as never,
  },
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
});

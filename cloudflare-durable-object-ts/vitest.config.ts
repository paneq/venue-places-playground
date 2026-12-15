import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        // Pure domain logic: plain Node.js, no Cloudflare runtime involved.
        test: { name: "domain", include: ["test/domain/**/*.test.ts"], environment: "node" },
      },
      {
        // HTTP API end to end: Worker + Durable Object with SQLite storage, inside workerd.
        plugins: [cloudflareTest({ wrangler: { configPath: "./wrangler.jsonc" } })],
        test: { name: "api", include: ["test/api/**/*.test.ts"] },
      },
    ],
  },
});

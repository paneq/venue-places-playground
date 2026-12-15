import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  server: { port: 5173 },
  test: {
    projects: [
      {
        // Components and client logic, with the backends replaced by fakes.
        extends: true,
        test: {
          name: "ui",
          environment: "jsdom",
          include: ["test/**/*.test.{ts,tsx}"],
          setupFiles: ["test/setup.ts"],
        },
      },
      {
        // The shared HTTP contract, run against live backends (see contract/README.md).
        extends: true,
        test: {
          name: "contract",
          environment: "node",
          include: ["contract/**/*.test.ts"],
          testTimeout: 30_000,
        },
      },
    ],
  },
});

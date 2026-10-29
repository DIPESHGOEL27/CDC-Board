import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["lib/**/*.test.ts", "app/**/*.test.ts", "test/**/*.test.ts"],
    testTimeout: 30_000,
    // Each DB test file boots an in-memory Postgres (PGlite) and runs migrations.
    hookTimeout: 60_000,
    maxWorkers: 4,
  },
});

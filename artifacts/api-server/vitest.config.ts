import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    globals: false,
    // Run each file in its own worker so module mocks don't bleed between tests
    pool: "forks",
    // Sequenced to avoid DB race conditions across test files
    fileParallelism: false,
    include: ["src/**/*.test.ts"],
    // Allow real DB connections (DATABASE_URL from env)
    testTimeout: 30_000,
  },
});

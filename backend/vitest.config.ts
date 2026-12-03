import "dotenv/config";
import { defineConfig } from "vitest/config";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

export default defineConfig({
  test: {
    globalSetup: ["./src/test/globalSetup.ts"],
    fileParallelism: false, // database tests must not run at the same time as each other
    testTimeout: 30_000,
    hookTimeout: 60_000,
    env: {
      // If any test accidentally asks for "the" database, it gets the test one
      DATABASE_URL: testDatabaseUrl ?? "postgresql://tests-disabled:none@localhost:1/none",
    },
  },
});
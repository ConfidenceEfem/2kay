import { execSync } from "node:child_process";

export default function setup() {
  const testUrl = process.env.TEST_DATABASE_URL;

  if (!testUrl) {
    console.warn("TEST_DATABASE_URL is not set: database tests will be skipped.");
    return;
  }

  if (testUrl === process.env.DATABASE_URL) {
    throw new Error(
      "TEST_DATABASE_URL must be a different database from DATABASE_URL. The tests wipe every table."
    );
  }

  execSync("npx prisma migrate deploy", {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: testUrl },
  });
}
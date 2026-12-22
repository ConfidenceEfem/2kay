import { describe, it, expect } from "vitest";
import { loadEnv } from "./env.js";

const base = {
  DATABASE_URL: "postgresql://user:pass@localhost:5432/db",
  JWT_SECRET: "x".repeat(32),
  IDENTITY_HASH_SECRET: "h".repeat(32),
  KORA_SECRET_KEY: "sk_test_abc",
};

describe("email settings", () => {
  it("are optional, and the sender name defaults to 2kay", () => {
    const env = loadEnv(base);
    expect(env.BREVO_API_KEY).toBeUndefined();
    expect(env.EMAIL_FROM_NAME).toBe("2kay");
  });

  it("need the key and the sender address together", () => {
    expect(() => loadEnv({ ...base, BREVO_API_KEY: "k" })).toThrow(/EMAIL_FROM/);
    expect(() => loadEnv({ ...base, EMAIL_FROM: "hello@2kay.app" })).toThrow(/BREVO_API_KEY/);
    expect(loadEnv({ ...base, BREVO_API_KEY: "k", EMAIL_FROM: "hello@2kay.app" }).EMAIL_FROM).toBe("hello@2kay.app");
  });
});
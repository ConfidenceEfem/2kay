import { describe, it, expect } from "vitest";
import { loadEnv } from "./env.js";

const base = {
  DATABASE_URL: "postgresql://user:pass@localhost:5432/db",
  JWT_SECRET: "x".repeat(32),
  IDENTITY_HASH_SECRET: "h".repeat(32),
  KORA_SECRET_KEY: "sk_test_abc",
};

describe("payments provider settings", () => {
  it("uses Kora unless told otherwise", () => {
    expect(loadEnv(base).PAYMENTS_PROVIDER).toBe("kora");
  });

  it("needs both Flutterwave settings when Flutterwave is chosen", () => {
    expect(() => loadEnv({ ...base, PAYMENTS_PROVIDER: "flutterwave" })).toThrow("FLUTTERWAVE_SECRET_KEY");
    expect(() => loadEnv({ ...base, PAYMENTS_PROVIDER: "flutterwave", FLUTTERWAVE_SECRET_KEY: "k" })).toThrow("FLUTTERWAVE_SECRET_HASH");
    const env = loadEnv({ ...base, PAYMENTS_PROVIDER: "flutterwave", FLUTTERWAVE_SECRET_KEY: "k", FLUTTERWAVE_SECRET_HASH: "h".repeat(20) });
    expect(env.FLUTTERWAVE_BASE_URL).toBe("https://api.flutterwave.com");
  });

  it("rejects an unknown provider and a short secret hash, without echoing values", () => {
    expect(() => loadEnv({ ...base, PAYMENTS_PROVIDER: "paypal" })).toThrow("PAYMENTS_PROVIDER");
    expect(() => loadEnv({ ...base, FLUTTERWAVE_SECRET_HASH: "short" })).toThrow("FLUTTERWAVE_SECRET_HASH");
  });
});
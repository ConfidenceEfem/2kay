import { describe, it, expect } from "vitest";
import { loadEnv } from "./env.js";

const base = {
  DATABASE_URL: "postgresql://user:pass@localhost:5432/db",
  JWT_SECRET: "x".repeat(32),
  IDENTITY_HASH_SECRET: "h".repeat(32),
  KORA_SECRET_KEY: "sk_test_abc",
};

describe("social login credentials in the environment", () => {
  it("are all optional", () => {
    const env = loadEnv(base);

    expect(env.X_CLIENT_ID).toBeUndefined();
    expect(env.TIKTOK_CLIENT_KEY).toBeUndefined();
    expect(env.TELEGRAM_BOT_ID).toBeUndefined();
  });

  it("accept a complete pair for each platform", () => {
    const env = loadEnv({
      ...base,
      X_CLIENT_ID: "x_id",
      X_CLIENT_SECRET: "x_secret",
      TIKTOK_CLIENT_KEY: "tt_key",
      TIKTOK_CLIENT_SECRET: "tt_secret",
      TELEGRAM_BOT_ID: "123",
      TELEGRAM_BOT_SECRET: "tg_secret",
    });

    expect(env.X_CLIENT_ID).toBe("x_id");
    expect(env.TIKTOK_CLIENT_SECRET).toBe("tt_secret");
    expect(env.TELEGRAM_BOT_ID).toBe("123");
  });

  it.each([
    ["X_CLIENT_ID", "X_CLIENT_SECRET"],
    ["X_CLIENT_SECRET", "X_CLIENT_ID"],
    ["TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET"],
    ["TIKTOK_CLIENT_SECRET", "TIKTOK_CLIENT_KEY"],
    ["TELEGRAM_BOT_ID", "TELEGRAM_BOT_SECRET"],
    ["TELEGRAM_BOT_SECRET", "TELEGRAM_BOT_ID"],
  ])("refuse %s without %s", (given, missing) => {
    expect(() => loadEnv({ ...base, [given]: "value" })).toThrow(missing);
  });

  it("never put the credential values in the error message", () => {
    let message = "";
    try {
      loadEnv({ ...base, X_CLIENT_SECRET: "super-secret-value" });
    } catch (error) {
      message = (error as Error).message;
    }

    expect(message).toContain("X_CLIENT_ID");
    expect(message).not.toContain("super-secret-value");
  });
});
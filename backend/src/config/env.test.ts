import { describe, it, expect } from "vitest";
import { loadEnv } from "./env.js";

const base = {
  DATABASE_URL: "postgresql://user:pass@localhost:5432/db",
  JWT_SECRET: "x".repeat(32),
  IDENTITY_HASH_SECRET: "h".repeat(32),
  KORA_SECRET_KEY: "sk_test_abc",
};

describe("loadEnv", () => {
  it("applies defaults", () => {
    const env = loadEnv(base);

    expect(env.PORT).toBe(4000);
    expect(env.FRONTEND_URL).toBe("http://localhost:5173");
    expect(env.BACKEND_URL).toBe("http://localhost:4000");
    expect(env.KORA_BASE_URL).toBe("https://api.korapay.com");
    expect(env.JWT_EXPIRES_IN_SECONDS).toBe(604800);
  });

  it("turns PORT into a number", () => {
    expect(loadEnv({ ...base, PORT: "8080" }).PORT).toBe(8080);
  });

  it("fails when the Kora key is missing or empty", () => {
    expect(() => loadEnv({ ...base, KORA_SECRET_KEY: undefined })).toThrow("KORA_SECRET_KEY");
    expect(() => loadEnv({ ...base, KORA_SECRET_KEY: "" })).toThrow("KORA_SECRET_KEY");
  });

  it("fails when DATABASE_URL is missing or not a postgres url", () => {
    expect(() => loadEnv({ ...base, DATABASE_URL: undefined })).toThrow("DATABASE_URL");
    expect(() => loadEnv({ ...base, DATABASE_URL: "mysql://x" })).toThrow("DATABASE_URL");
  });

  it("fails when IDENTITY_HASH_SECRET is missing or too short", () => {
    expect(() => loadEnv({ ...base, IDENTITY_HASH_SECRET: undefined })).toThrow("IDENTITY_HASH_SECRET");
    expect(() => loadEnv({ ...base, IDENTITY_HASH_SECRET: "short" })).toThrow("IDENTITY_HASH_SECRET");
  });

  it("fails when JWT_SECRET is missing or too short", () => {
    expect(() => loadEnv({ ...base, JWT_SECRET: undefined })).toThrow("JWT_SECRET");
    expect(() => loadEnv({ ...base, JWT_SECRET: "short" })).toThrow("JWT_SECRET");
  });

  it("fails when FRONTEND_URL or BACKEND_URL is not a url", () => {
    expect(() => loadEnv({ ...base, FRONTEND_URL: "not-a-url" })).toThrow("FRONTEND_URL");
    expect(() => loadEnv({ ...base, BACKEND_URL: "not-a-url" })).toThrow("BACKEND_URL");
  });

  it("removes trailing slashes from every url", () => {
    const env = loadEnv({
      ...base,
      FRONTEND_URL: "https://app.example.com/",
      BACKEND_URL: "https://api.example.com/",
      KORA_BASE_URL: "https://api.korapay.com/",
    });

    expect(env.FRONTEND_URL).toBe("https://app.example.com");
    expect(env.BACKEND_URL).toBe("https://api.example.com");
    expect(env.KORA_BASE_URL).toBe("https://api.korapay.com");
  });

  it("treats the Telegram bot token as optional", () => {
    expect(loadEnv(base).TELEGRAM_BOT_TOKEN).toBeUndefined();
    expect(loadEnv({ ...base, TELEGRAM_BOT_TOKEN: "123:abc" }).TELEGRAM_BOT_TOKEN).toBe("123:abc");
  });

  it("never puts secret values in the error message", () => {
    let message = "";
    try {
      loadEnv({ ...base, JWT_SECRET: "short-secret-value", DATABASE_URL: "mysql://user:hunter2@host/db" });
    } catch (error) {
      message = (error as Error).message;
    }

    expect(message).toContain("Invalid environment variables");
    expect(message).not.toContain("short-secret-value");
    expect(message).not.toContain("hunter2");
  });
});
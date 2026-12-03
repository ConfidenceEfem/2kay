import { describe, it, expect } from "vitest";
import { loadEnv } from "./env.js";

const valid = {
  KORA_SECRET_KEY: "sk_test_abc",
  DATABASE_URL: "postgresql://user:pass@localhost:5432/db",
};

function messageFrom(source: NodeJS.ProcessEnv): string {
  try {
    loadEnv(source);
  } catch (error) {
    return (error as Error).message;
  }
  return "";
}

describe("loadEnv", () => {
  it("applies defaults when only the required settings are present", () => {
    const env = loadEnv(valid);

    expect(env.PORT).toBe(4000);
    expect(env.NODE_ENV).toBe("development");
    expect(env.FRONTEND_URL).toBe("http://localhost:5173");
    expect(env.KORA_BASE_URL).toBe("https://api.korapay.com");
  });

  it("turns PORT from text into a number", () => {
    expect(loadEnv({ ...valid, PORT: "5000" }).PORT).toBe(5000);
  });

  it("throws and names the setting when KORA_SECRET_KEY is missing", () => {
    expect(() => loadEnv({ DATABASE_URL: valid.DATABASE_URL })).toThrow(/KORA_SECRET_KEY/);
  });

  it("throws when KORA_SECRET_KEY is empty", () => {
    expect(() => loadEnv({ ...valid, KORA_SECRET_KEY: "" })).toThrow(/KORA_SECRET_KEY/);
  });

  it("throws and names the setting when DATABASE_URL is missing", () => {
    expect(() => loadEnv({ KORA_SECRET_KEY: valid.KORA_SECRET_KEY })).toThrow(/DATABASE_URL/);
  });

  it("throws when DATABASE_URL is not a postgres URL", () => {
    expect(() => loadEnv({ ...valid, DATABASE_URL: "mysql://u:p@h/db" })).toThrow(/DATABASE_URL/);
  });

  it("throws when FRONTEND_URL is not a URL", () => {
    expect(() => loadEnv({ ...valid, FRONTEND_URL: "not-a-url" })).toThrow(/FRONTEND_URL/);
  });

  it("removes a trailing slash from KORA_BASE_URL", () => {
    const env = loadEnv({ ...valid, KORA_BASE_URL: "https://api.korapay.com/" });
    expect(env.KORA_BASE_URL).toBe("https://api.korapay.com");
  });

  it("never prints secret values in its error message", () => {
    const message = messageFrom({
      KORA_SECRET_KEY: "sk_super_secret",
      DATABASE_URL: "mysql://u:hunter2@h/db",
      PORT: "abc",
    });

    expect(message).not.toBe("");
    expect(message).not.toContain("sk_super_secret");
    expect(message).not.toContain("hunter2");
  });
});
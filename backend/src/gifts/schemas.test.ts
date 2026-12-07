import { describe, it, expect } from "vitest";
import { createGiftSchema } from "./schemas.js";

const valid = {
  platform: "TELEGRAM",
  username: "ada_lovelace",
  tokens: 5,
  paymentCurrency: "usd",
};

describe("createGiftSchema", () => {
  it("accepts a valid gift and normalizes it", () => {
    const parsed = createGiftSchema.parse({ ...valid, username: " @Ada_Lovelace ", message: "  Enjoy!  " });

    expect(parsed.username).toBe("ada_lovelace");
    expect(parsed.paymentCurrency).toBe("USD");
    expect(parsed.message).toBe("Enjoy!");
    expect(parsed.anonymous).toBe(false);
  });

  it("turns empty optional text into undefined", () => {
    const parsed = createGiftSchema.parse({ ...valid, message: "   ", senderName: "" });

    expect(parsed.message).toBeUndefined();
    expect(parsed.senderName).toBeUndefined();
  });

  it.each([0, 501, 1.5, -2])("rejects %s tokens", (tokens) => {
    expect(createGiftSchema.safeParse({ ...valid, tokens }).success).toBe(false);
  });

    it("rejects an unknown platform", () => {
    expect(createGiftSchema.safeParse({ ...valid, platform: "FACEBOOK" }).success).toBe(false);
  });

  it("enforces Telegram handle length", () => {
    expect(createGiftSchema.safeParse({ ...valid, username: "ada" }).success).toBe(false);
    expect(createGiftSchema.safeParse({ ...valid, username: "a".repeat(33) }).success).toBe(false);
  });

  it("enforces X handle length", () => {
    expect(createGiftSchema.safeParse({ ...valid, platform: "X", username: "ada" }).success).toBe(true);
    expect(createGiftSchema.safeParse({ ...valid, platform: "X", username: "a".repeat(16) }).success).toBe(false);
  });

  it("rejects handles with invalid characters", () => {
    expect(createGiftSchema.safeParse({ ...valid, username: "ada!!lovelace" }).success).toBe(false);
  });

  it("rejects a malformed currency code and an over-long message", () => {
    expect(createGiftSchema.safeParse({ ...valid, paymentCurrency: "DOLLARS" }).success).toBe(false);
    expect(createGiftSchema.safeParse({ ...valid, message: "x".repeat(281) }).success).toBe(false);
  });
});
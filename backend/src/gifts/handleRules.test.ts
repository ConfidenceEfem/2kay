import { describe, it, expect } from "vitest";
import { createGiftSchema } from "./schemas.js";

const base = { tokens: 5, paymentCurrency: "USD" };

const parse = (platform: string, username: string) => createGiftSchema.safeParse({ ...base, platform, username });
const usernameOf = (platform: string, username: string) => {
  const result = parse(platform, username);
  if (!result.success) throw new Error(`Expected ${platform} "${username}" to be accepted`);
  return result.data.username;
};

describe("handle rules per platform", () => {
  describe("TikTok", () => {
    it("accepts letters, numbers, underscores and periods, lowercased, with or without @", () => {
      expect(usernameOf("TIKTOK", "ada.lovelace")).toBe("ada.lovelace");
      expect(usernameOf("TIKTOK", "@Ada_Lovelace.99")).toBe("ada_lovelace.99");
    });

    it.each([
      ["too short", "a"],
      ["too long", "a".repeat(25)],
      ["ends with a period", "ada."],
      ["has a space", "ada lovelace"],
      ["has a hyphen", "ada-lovelace"],
    ])("rejects a handle that is %s", (_label, username) => {
      expect(parse("TIKTOK", username).success).toBe(false);
    });

    it("accepts the length limits exactly", () => {
      expect(parse("TIKTOK", "ab").success).toBe(true);
      expect(parse("TIKTOK", "a".repeat(24)).success).toBe(true);
    });
  });

  describe("Telegram and X keep their rules", () => {
    it("does not allow periods", () => {
      expect(parse("TELEGRAM", "ada.lovelace").success).toBe(false);
      expect(parse("X", "ada.lovelace").success).toBe(false);
    });

    it("keeps their length limits", () => {
      expect(parse("TELEGRAM", "abcd").success).toBe(false);
      expect(parse("TELEGRAM", "abcde").success).toBe(true);
      expect(parse("X", "a").success).toBe(true);
      expect(parse("X", "a".repeat(16)).success).toBe(false);
    });
  });

  it("refuses a platform we don't support", () => {
    expect(parse("FACEBOOK", "ada_lovelace").success).toBe(false);
  });
});
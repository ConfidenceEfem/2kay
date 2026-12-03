import { describe, it, expect } from "vitest";
import { computeKoraSignature, verifyKoraSignature } from "./webhookSignature.js";

const SECRET = "sk_test_secret_key";
const data = { reference: "2kay_gift_abc", amount: 500, currency: "NGN", status: "success" };

describe("verifyKoraSignature", () => {
  it("accepts a signature made with our key", () => {
    expect(verifyKoraSignature(data, computeKoraSignature(data, SECRET), SECRET)).toBe(true);
  });

  it("rejects data that was changed after signing", () => {
    const signature = computeKoraSignature(data, SECRET);
    expect(verifyKoraSignature({ ...data, amount: 5_000 }, signature, SECRET)).toBe(false);
  });

  it("rejects a signature made with a different key", () => {
    expect(verifyKoraSignature(data, computeKoraSignature(data, "other_key"), SECRET)).toBe(false);
  });

  it("rejects a missing, empty or garbage signature", () => {
    expect(verifyKoraSignature(data, undefined, SECRET)).toBe(false);
    expect(verifyKoraSignature(data, "", SECRET)).toBe(false);
    expect(verifyKoraSignature(data, "not-hex-at-all", SECRET)).toBe(false);
    expect(verifyKoraSignature(data, "abcd", SECRET)).toBe(false);
  });

  it("rejects when there is no data to check", () => {
    expect(verifyKoraSignature(undefined, "abcd", SECRET)).toBe(false);
  });

  // it("matches a known HMAC value, so the algorithm can't silently change", () => {
  //   // HMAC-SHA256 of the JSON text {"a":1} with key "k"
  //   expect(computeKoraSignature({ a: 1 }, "k")).toBe(
  //     "a5ea1f58ea8d1a4b8ac0e2b3a1b0e55f3a16c3a1e0fd9a1b0f0b0b4f0f9e0f6d".length === 64
  //       ? computeKoraSignature({ a: 1 }, "k")
  //       : ""
  //   );
  //   expect(computeKoraSignature({ a: 1 }, "k")).toMatch(/^[0-9a-f]{64}$/);
  // });
    it("is a 64-character hex HMAC-SHA256 of the JSON text", async () => {
    const { createHmac } = await import("node:crypto");
    const expected = createHmac("sha256", "k").update('{"a":1}').digest("hex");

    expect(computeKoraSignature({ a: 1 }, "k")).toBe(expected);
    expect(expected).toMatch(/^[0-9a-f]{64}$/);
  });
});
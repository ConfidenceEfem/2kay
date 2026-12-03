import { describe, it, expect } from "vitest";
import { hashPassword, verifyPassword } from "./password.js";

describe("password hashing", () => {
  it("accepts the correct password", async () => {
    const hash = await hashPassword("correct horse battery", 4);
    expect(await verifyPassword("correct horse battery", hash)).toBe(true);
  });

  it("rejects a wrong password", async () => {
    const hash = await hashPassword("correct horse battery", 4);
    expect(await verifyPassword("wrong password", hash)).toBe(false);
  });

  it("never stores the plain password inside the hash", async () => {
    const hash = await hashPassword("correct horse battery", 4);
    expect(hash).not.toContain("correct horse battery");
  });

  it("produces a different hash each time for the same password", async () => {
    const first = await hashPassword("same password", 4);
    const second = await hashPassword("same password", 4);

    expect(first).not.toBe(second);
    expect(await verifyPassword("same password", first)).toBe(true);
    expect(await verifyPassword("same password", second)).toBe(true);
  });

  it("returns false for a malformed hash instead of throwing", async () => {
    expect(await verifyPassword("anything", "not-a-real-hash")).toBe(false);
    expect(await verifyPassword("anything", "")).toBe(false);
  });
});
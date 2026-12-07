import { createHash } from "node:crypto";
import { describe, it, expect } from "vitest";
import { generatePkcePair } from "./pkce.js";

describe("generatePkcePair", () => {
  it("makes a challenge that is the SHA-256 hash of the verifier", () => {
    const { codeVerifier, codeChallenge } = generatePkcePair();

    expect(codeChallenge).toBe(createHash("sha256").update(codeVerifier).digest("base64url"));
  });

  it("uses only URL-safe characters, in the length the standard requires", () => {
    const { codeVerifier, codeChallenge } = generatePkcePair();

    expect(codeVerifier).toMatch(/^[A-Za-z0-9_-]{43,128}$/);
    expect(codeChallenge).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it("never repeats", () => {
    expect(generatePkcePair().codeVerifier).not.toBe(generatePkcePair().codeVerifier);
  });
});
import { describe, it, expect } from "vitest";
import { signToken, verifyToken } from "./token.js";

const secret = "a".repeat(32);
const options = { secret, expiresInSeconds: 60 };

const base64url = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");

describe("login tokens", () => {
  it("returns the user id from a valid token", () => {
    const token = signToken("user_1", options);
    expect(verifyToken(token, secret)).toEqual({ userId: "user_1" });
  });

  it("rejects a token signed with a different secret", () => {
    const token = signToken("user_1", options);
    expect(verifyToken(token, "b".repeat(32))).toBeNull();
  });

  it("rejects an expired token", () => {
    const token = signToken("user_1", { secret, expiresInSeconds: -10 });
    expect(verifyToken(token, secret)).toBeNull();
  });

  it("rejects a token whose payload was swapped to another user", () => {
    const [header, , signature] = signToken("user_1", options).split(".");
    const [, otherPayload] = signToken("user_2", options).split(".");

    expect(verifyToken(`${header}.${otherPayload}.${signature}`, secret)).toBeNull();
  });

  it("rejects an unsigned token that claims alg none", () => {
    const forged = `${base64url({ alg: "none", typ: "JWT" })}.${base64url({ sub: "user_1" })}.`;
    expect(verifyToken(forged, secret)).toBeNull();
  });

  it("rejects garbage and empty strings", () => {
    expect(verifyToken("garbage", secret)).toBeNull();
    expect(verifyToken("", secret)).toBeNull();
  });
});
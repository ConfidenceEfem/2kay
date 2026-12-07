import { describe, it, expect } from "vitest";
import jwt from "jsonwebtoken";
import { signToken, verifyToken } from "../auth/token.js";
import { signQuote, verifyQuote } from "./quoteToken.js";

const SECRET = "q".repeat(32);
const NOW = new Date("2026-12-04T10:00:00Z");

const claims = {
  userId: "user_1",
  identityId: "identity_1",
  tokens: 20,
  currency: "GHS",
  rateReference: "rate_1",
  rate: 0.007,
  toAmount: 14,
  expiresAt: new Date(NOW.getTime() + 60_000),
};

describe("withdrawal quote tokens", () => {
  it("round-trips everything that was quoted", () => {
    const { token, quoteId } = signQuote(claims, SECRET);

    expect(verifyQuote(token, SECRET, NOW)).toEqual({ ok: true, claims: { ...claims, quoteId } });
  });

  it("gives every quote its own id", () => {
    expect(signQuote(claims, SECRET).quoteId).not.toBe(signQuote(claims, SECRET).quoteId);
  });

  it("expires when the quoted rate does", () => {
    const { token } = signQuote(claims, SECRET);

    expect(verifyQuote(token, SECRET, new Date(NOW.getTime() + 59_000)).ok).toBe(true);
    expect(verifyQuote(token, SECRET, new Date(NOW.getTime() + 61_000))).toEqual({ ok: false, reason: "EXPIRED" });
  });

  it("rejects a token signed with another secret", () => {
    const { token } = signQuote(claims, "z".repeat(32));

    expect(verifyQuote(token, SECRET, NOW)).toEqual({ ok: false, reason: "INVALID" });
  });

  it("rejects a token whose contents were swapped", () => {
    const [header, , signature] = signQuote(claims, SECRET).token.split(".");
    const [, otherPayload] = signQuote({ ...claims, toAmount: 9_999 }, SECRET).token.split(".");

    expect(verifyQuote(`${header}.${otherPayload}.${signature}`, SECRET, NOW).ok).toBe(false);
  });

  it("rejects a login token, and a quote cannot be used as a login token", () => {
    const login = signToken("user_1", { secret: SECRET, expiresInSeconds: 60 });
    const { token: quote } = signQuote(claims, SECRET);

    expect(verifyQuote(login, SECRET, NOW)).toEqual({ ok: false, reason: "INVALID" });
    expect(verifyToken(quote, SECRET)).toBeNull();
  });

  it("rejects a signed token that is missing quote fields", () => {
    const incomplete = jwt.sign({ typ: "withdrawal-quote", uid: "u" }, SECRET, { expiresIn: 60 });

    expect(verifyQuote(incomplete, SECRET).ok).toBe(false);
  });

  it("rejects garbage", () => {
    expect(verifyQuote("garbage", SECRET).ok).toBe(false);
    expect(verifyQuote("", SECRET).ok).toBe(false);
  });
});
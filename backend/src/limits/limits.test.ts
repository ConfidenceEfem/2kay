import { describe, it, expect } from "vitest";
import { checkSend, checkWithdraw, tierOf } from "./limits.js";

const d = new Date("2026-12-01");
const none = { kycVerifiedAt: null, ninVerifiedAt: null, manualReviewAt: null };
const k = (n: number) => n * 100;

describe("tierOf", () => {
  it("is NONE for guests and unverified users", () => {
    expect(tierOf(null)).toBe("NONE");
    expect(tierOf(none)).toBe("NONE");
  });
  it("follows the highest check passed", () => {
    expect(tierOf({ ...none, kycVerifiedAt: d })).toBe("BVN");
    expect(tierOf({ ...none, kycVerifiedAt: d, ninVerifiedAt: d })).toBe("NIN");
    expect(tierOf({ kycVerifiedAt: d, ninVerifiedAt: d, manualReviewAt: d })).toBe("REVIEWED");
  });
  it("never drops below a higher check even if a lower one is missing", () => {
    expect(tierOf({ ...none, ninVerifiedAt: d })).toBe("NIN");
  });
});

describe("checkSend", () => {
  it("lets an unverified sender give up to N20,000 in one gift", () => {
    expect(checkSend({ tier: "NONE", amountKobo: k(20_000), sentLast30dKobo: 0 }).ok).toBe(true);
  });
  it("blocks one gift above N20,000 and points to the next tier", () => {
    const r = checkSend({ tier: "NONE", amountKobo: k(20_100), sentLast30dKobo: 0 });
    expect(r).toMatchObject({ ok: false, code: "PER_ITEM_LIMIT", limitKobo: k(20_000), upgradeTo: "NIN" });
  });
  it("blocks many small gifts that add up past the 30-day cap", () => {
    const r = checkSend({ tier: "NONE", amountKobo: k(10_000), sentLast30dKobo: k(95_000) });
    expect(r).toMatchObject({ ok: false, code: "WINDOW_LIMIT", remainingKobo: k(5_000) });
  });
  it("applies the per-gift cap to each gift of a bulk payment, not to the total", () => {
    // 25 gifts of N1,000 is N25,000 in all: fine, since no single gift passes N20,000
    expect(checkSend({ tier: "NONE", amountKobo: k(25_000), largestGiftKobo: k(1_000), sentLast30dKobo: 0 }).ok).toBe(true);
    expect(checkSend({ tier: "NONE", amountKobo: k(25_000), largestGiftKobo: k(21_000), sentLast30dKobo: 0 })).toMatchObject({ ok: false, code: "PER_ITEM_LIMIT" });
    // ...but the whole payment still counts toward the 30-day cap
    expect(checkSend({ tier: "NONE", amountKobo: k(25_000), largestGiftKobo: k(1_000), sentLast30dKobo: k(80_000) })).toMatchObject({ ok: false, code: "WINDOW_LIMIT" });
  });
  it("raises the cap after the NIN check", () => {
    expect(checkSend({ tier: "NIN", amountKobo: k(300_000), sentLast30dKobo: 0 }).ok).toBe(true);
    expect(checkSend({ tier: "BVN", amountKobo: k(300_000), sentLast30dKobo: 0 }).ok).toBe(false);
  });
});

describe("checkWithdraw", () => {
  it("needs BVN before any withdrawal", () => {
    expect(checkWithdraw({ tier: "NONE", amountKobo: k(500), withdrawnLast24hKobo: 0, withdrawnLast30dKobo: 0 })).toMatchObject({ ok: false, code: "VERIFICATION_REQUIRED", upgradeTo: "BVN" });
  });
  it("allows N50,000 a day at BVN level", () => {
    expect(checkWithdraw({ tier: "BVN", amountKobo: k(50_000), withdrawnLast24hKobo: 0, withdrawnLast30dKobo: 0 }).ok).toBe(true);
  });
  it("counts what was already taken out today", () => {
    const r = checkWithdraw({ tier: "BVN", amountKobo: k(20_000), withdrawnLast24hKobo: k(40_000), withdrawnLast30dKobo: k(40_000) });
    expect(r).toMatchObject({ ok: false, code: "DAILY_LIMIT", remainingKobo: k(10_000), upgradeTo: "NIN" });
  });
  it("stops the 30-day total even when each day is fine", () => {
    const r = checkWithdraw({ tier: "BVN", amountKobo: k(30_000), withdrawnLast24hKobo: 0, withdrawnLast30dKobo: k(490_000) });
    expect(r).toMatchObject({ ok: false, code: "WINDOW_LIMIT", remainingKobo: k(10_000) });
  });
  it("lets the top tier reach N2,000,000 a day and has nothing higher to upgrade to", () => {
    expect(checkWithdraw({ tier: "REVIEWED", amountKobo: k(2_000_000), withdrawnLast24hKobo: 0, withdrawnLast30dKobo: 0 }).ok).toBe(true);
    expect(checkWithdraw({ tier: "REVIEWED", amountKobo: k(2_000_001), withdrawnLast24hKobo: 0, withdrawnLast30dKobo: 0 })).toMatchObject({ ok: false, upgradeTo: null });
  });
});
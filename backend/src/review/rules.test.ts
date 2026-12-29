import { describe, it, expect } from "vitest";
import { giftFlagsFor, withdrawalFlagsFor } from "./rules.js";

const base = { amountKobo: 50_000, sameSenderGiftsIn24h: 1, selfGift: false };

describe("review rules", () => {
  it("flags nothing for an ordinary gift", () => {
    expect(giftFlagsFor(base)).toEqual([]);
  });
  it("flags a large gift from N40,000", () => {
    expect(giftFlagsFor({ ...base, amountKobo: 3_999_999 })).toEqual([]);
    expect(giftFlagsFor({ ...base, amountKobo: 4_000_000 }).map((f) => f.kind)).toEqual(["LARGE_GIFT"]);
  });
  it("flags five or more gifts from one sender to one handle in a day", () => {
    expect(giftFlagsFor({ ...base, sameSenderGiftsIn24h: 4 })).toEqual([]);
    expect(giftFlagsFor({ ...base, sameSenderGiftsIn24h: 5 }).map((f) => f.kind)).toEqual(["RAPID_REPEAT"]);
  });
  it("flags a gift from the handle's own owner", () => {
    expect(giftFlagsFor({ ...base, selfGift: true }).map((f) => f.kind)).toEqual(["SELF_GIFT"]);
  });
  it("can raise several flags on one gift", () => {
    expect(giftFlagsFor({ amountKobo: 20_000_000, sameSenderGiftsIn24h: 6, selfGift: true })).toHaveLength(3);
  });
  it("flags a large withdrawal from N200,000", () => {
    expect(withdrawalFlagsFor(13_999_999)).toEqual([]);
    expect(withdrawalFlagsFor(20_000_000).map((f) => f.kind)).toEqual(["LARGE_WITHDRAWAL"]);
  });
});
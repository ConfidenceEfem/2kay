// Tiers and caps. Pure functions only: no database, no clock, so the rules are easy to read and test.
// Every number here is a STARTING VALUE. Confirm them with Kora's compliance team before going live.

export type Tier = "NONE" | "BVN" | "NIN" | "REVIEWED";

export interface TierFields {
  kycVerifiedAt: Date | null; // BVN checked through Kora
  ninVerifiedAt: Date | null; // NIN + selfie checked
  manualReviewAt: Date | null; // a person at 2kay reviewed the account
}

// Highest level reached wins. A later level never exists without the one below it,
// but we check from the top anyway so odd data can't lower anyone's tier.
export function tierOf(user: TierFields | null | undefined): Tier {
  if (!user) return "NONE";
  if (user.manualReviewAt) return "REVIEWED";
  if (user.ninVerifiedAt) return "NIN";
  if (user.kycVerifiedAt) return "BVN";
  return "NONE";
}

const naira = (n: number) => n * 100; // kobo

interface Cap {
  perItemKobo: number; // one gift, or one withdrawal
  windowKobo: number; // all gifts sent in 30 days, or all withdrawals in 30 days
  dailyKobo?: number; // withdrawals only: all taken out in the last 24 hours
}

// What someone can SEND. Guests (no account) count as NONE.
// BVN proves who someone is but is not enough to send more: that takes the NIN check.
export const SEND_CAPS: Record<Tier, Cap> = {
  NONE: { perItemKobo: naira(20_000), windowKobo: naira(100_000) },
  BVN: { perItemKobo: naira(20_000), windowKobo: naira(100_000) },
  NIN: { perItemKobo: naira(500_000), windowKobo: naira(2_000_000) },
  REVIEWED: { perItemKobo: naira(2_000_000), windowKobo: naira(10_000_000) },
};

// What someone can WITHDRAW. Without BVN there is no withdrawal at all.
export const WITHDRAW_CAPS: Record<Tier, Cap> = {
  NONE: { perItemKobo: 0, windowKobo: 0, dailyKobo: 0 },
  BVN: { perItemKobo: naira(50_000), windowKobo: naira(500_000), dailyKobo: naira(50_000) },
  NIN: { perItemKobo: naira(500_000), windowKobo: naira(5_000_000), dailyKobo: naira(500_000) },
  REVIEWED: { perItemKobo: naira(2_000_000), windowKobo: naira(20_000_000), dailyKobo: naira(2_000_000) },
};

// The next tier that actually raises a cap. For withdrawing, BVN is the first step. For sending, BVN changes
// nothing: the NIN check is what lifts the cap.
export interface TierLimits {
  sendPerGiftKobo: number;
  sendWindowKobo: number;
  withdrawDailyKobo: number;
  withdrawWindowKobo: number;
}

// What one tier allows, in one place, so the app can show people their limits without copying the numbers
export function limitsFor(tier: Tier): TierLimits {
  const send = SEND_CAPS[tier];
  const withdraw = WITHDRAW_CAPS[tier];
  return {
    sendPerGiftKobo: send.perItemKobo,
    sendWindowKobo: send.windowKobo,
    withdrawDailyKobo: withdraw.dailyKobo ?? withdraw.perItemKobo,
    withdrawWindowKobo: withdraw.windowKobo,
  };
}

const NEXT_WITHDRAW: Record<Tier, Tier | null> = { NONE: "BVN", BVN: "NIN", NIN: "REVIEWED", REVIEWED: null };
const NEXT_SEND: Record<Tier, Tier | null> = { NONE: "NIN", BVN: "NIN", NIN: "REVIEWED", REVIEWED: null };

export type LimitCheck =
  | { ok: true }
  | {
      ok: false;
      code: "PER_ITEM_LIMIT" | "DAILY_LIMIT" | "WINDOW_LIMIT" | "VERIFICATION_REQUIRED";
      limitKobo: number; // the cap that was hit
      remainingKobo: number; // how much would still fit right now (never negative)
      upgradeTo: Tier | null; // the tier that raises this cap, if there is one
    };

const blocked = (code: "PER_ITEM_LIMIT" | "DAILY_LIMIT" | "WINDOW_LIMIT", tier: Tier, limitKobo: number, usedKobo: number, next: Record<Tier, Tier | null>): LimitCheck => ({
  ok: false,
  code,
  limitKobo,
  remainingKobo: Math.max(0, limitKobo - usedKobo),
  upgradeTo: next[tier],
});

// amountKobo is everything in this payment. For a bulk payment, largestGiftKobo is the biggest single gift in it:
// the per-gift cap applies to each gift, the 30-day cap to the whole payment.
export function checkSend(input: { tier: Tier; amountKobo: number; sentLast30dKobo: number; largestGiftKobo?: number }): LimitCheck {
  const cap = SEND_CAPS[input.tier];
  if ((input.largestGiftKobo ?? input.amountKobo) > cap.perItemKobo) return blocked("PER_ITEM_LIMIT", input.tier, cap.perItemKobo, 0, NEXT_SEND);
  if (input.sentLast30dKobo + input.amountKobo > cap.windowKobo) return blocked("WINDOW_LIMIT", input.tier, cap.windowKobo, input.sentLast30dKobo, NEXT_SEND);
  return { ok: true };
}

export function checkWithdraw(input: { tier: Tier; amountKobo: number; withdrawnLast24hKobo: number; withdrawnLast30dKobo: number }): LimitCheck {
  if (input.tier === "NONE") {
    return { ok: false, code: "VERIFICATION_REQUIRED", limitKobo: 0, remainingKobo: 0, upgradeTo: "BVN" };
  }
  const cap = WITHDRAW_CAPS[input.tier];
  if (input.amountKobo > cap.perItemKobo) return blocked("PER_ITEM_LIMIT", input.tier, cap.perItemKobo, 0, NEXT_WITHDRAW);
  const daily = cap.dailyKobo ?? cap.perItemKobo;
  if (input.withdrawnLast24hKobo + input.amountKobo > daily) return blocked("DAILY_LIMIT", input.tier, daily, input.withdrawnLast24hKobo, NEXT_WITHDRAW);
  if (input.withdrawnLast30dKobo + input.amountKobo > cap.windowKobo) return blocked("WINDOW_LIMIT", input.tier, cap.windowKobo, input.withdrawnLast30dKobo, NEXT_WITHDRAW);
  return { ok: true };
}
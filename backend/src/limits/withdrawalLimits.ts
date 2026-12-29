import type { Tx } from "../ledger/ledgerService.js";
import { WithdrawalError } from "../withdrawals/withdrawalService.js";
import { checkWithdraw, tierOf } from "./limits.js";
import type { LimitCheck, Tier } from "./limits.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const WINDOW_MS = 30 * DAY_MS;

// A failed withdrawal gave the money back, so it doesn't use up the limit. Everything else does.
const COUNTED = ["PENDING", "PROCESSING", "NEEDS_REVIEW", "PAID"] as const;

type LimitDb = Pick<Tx, "user" | "withdrawal">;

const naira = (kobo: number) => `₦${(kobo / 100).toLocaleString("en-NG")}`;
const TIER_NAME: Record<Tier, string> = { NONE: "verify your identity", BVN: "verify your BVN", NIN: "verify with your NIN and a selfie", REVIEWED: "ask us for a review" };

export function limitMessage(result: Extract<LimitCheck, { ok: false }>): string {
  const raise = result.upgradeTo ? ` To raise it, ${TIER_NAME[result.upgradeTo]}.` : "";
  switch (result.code) {
    case "VERIFICATION_REQUIRED":
      return `Verify your BVN before you withdraw.`;
    case "PER_ITEM_LIMIT":
      return `One withdrawal can be up to ${naira(result.limitKobo)}.${raise}`;
    case "DAILY_LIMIT":
      return `You can withdraw up to ${naira(result.limitKobo)} a day, and ${naira(result.remainingKobo)} is left for the next 24 hours.${raise}`;
    case "WINDOW_LIMIT":
      return `You can withdraw up to ${naira(result.limitKobo)} in 30 days, and ${naira(result.remainingKobo)} is left.${raise}`;
  }
}

// How much a person has withdrawn in the last `ms` milliseconds, counted the same way the limit counts it
export async function withdrawnSince(db: Pick<Tx, "withdrawal">, userId: string, ms: number, now: Date = new Date()): Promise<number> {
  const { _sum } = await db.withdrawal.aggregate({
    where: { userId, status: { in: [...COUNTED] }, createdAt: { gte: new Date(now.getTime() - ms) } },
    _sum: { amountKobo: true },
  });
  return _sum.amountKobo ?? 0;
}
export const WITHDRAW_DAY_MS = DAY_MS;
export const WITHDRAW_WINDOW_MS = WINDOW_MS;

// Throws LIMIT_EXCEEDED if this withdrawal would pass the person's cap.
export async function enforceWithdrawalLimit(db: LimitDb, userId: string, amountKobo: number, now: Date = new Date()): Promise<void> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { kycVerifiedAt: true, ninVerifiedAt: true, manualReviewAt: true } });
  const tier = tierOf(user);

  const sumSince = (ms: number) => withdrawnSince(db, userId, ms, now);

  const result = checkWithdraw({
    tier,
    amountKobo,
    withdrawnLast24hKobo: await sumSince(DAY_MS),
    withdrawnLast30dKobo: await sumSince(WINDOW_MS),
  });
  if (!result.ok) throw new WithdrawalError("LIMIT_EXCEEDED", [limitMessage(result)]);
}

// Inside a transaction: lock the user's row first, so two withdrawals started at the same moment
// are checked one after the other and cannot both slip under the cap.
export async function enforceWithdrawalLimitLocked(tx: Tx, userId: string, amountKobo: number, now?: Date): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
  await enforceWithdrawalLimit(tx, userId, amountKobo, now);
}
import type { Tx } from "../ledger/ledgerService.js";
import { GiftError } from "../gifts/giftService.js";
import { checkSend, tierOf } from "./limits.js";
import type { LimitCheck } from "./limits.js";

const WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
// A gift that was started but not yet paid counts for a short while, so nobody can open many
// unpaid gifts and pay them all afterwards. After that it stops counting: it was never paid.
const UNPAID_COUNTS_MS = 2 * 60 * 60 * 1000;

type LimitDb = Pick<Tx, "user" | "gift">;

const naira = (kobo: number) => `₦${(kobo / 100).toLocaleString("en-NG")}`;

export function sendLimitMessage(result: Extract<LimitCheck, { ok: false }>, hasAccount: boolean): string {
  const how = !hasAccount
    ? " Log in or create an account and verify with your NIN to send more."
    : result.upgradeTo === "NIN"
      ? " Verify with your NIN and a selfie to send more."
      : result.upgradeTo
        ? " Ask us for a review to send more."
        : "";
  if (result.code === "PER_ITEM_LIMIT") return `One gift can be up to ${naira(result.limitKobo)}.${how}`;
  return `You can send up to ${naira(result.limitKobo)} in 30 days, and ${naira(result.remainingKobo)} is left.${how}`;
}

// What a sender has paid (or just started paying) in the last 30 days, by account or by email address
export async function sentInWindow(db: Pick<Tx, "gift">, sender: { id: string | null; email: string }, now: Date = new Date()): Promise<number> {
  const who = [{ senderEmail: { equals: sender.email, mode: "insensitive" as const } }, ...(sender.id ? [{ senderId: sender.id }] : [])];
  const { _sum } = await db.gift.aggregate({
    where: {
      OR: who,
      createdAt: { gte: new Date(now.getTime() - WINDOW_MS) },
      AND: [
        {
          OR: [
            { status: "FUNDED" },
            { status: "PENDING", createdAt: { gte: new Date(now.getTime() - UNPAID_COUNTS_MS) } },
          ],
        },
      ],
    },
    _sum: { amountKobo: true },
  });
  return _sum.amountKobo ?? 0;
}

// Throws LIMIT_EXCEEDED if this payment would pass the sender's cap.
// Logged in, the account's tier decides. A guest is always the lowest tier, counted by email address.
export async function enforceSendLimit(
  db: LimitDb,
  sender: { id: string | null; email: string },
  giftsKobo: number | number[],
  now: Date = new Date()
): Promise<void> {
  const gifts = Array.isArray(giftsKobo) ? giftsKobo : [giftsKobo];
  const amountKobo = gifts.reduce((a, b) => a + b, 0);
  const user = sender.id
    ? await db.user.findUnique({ where: { id: sender.id }, select: { kycVerifiedAt: true, ninVerifiedAt: true, manualReviewAt: true } })
    : null;

  const sentLast30dKobo = await sentInWindow(db, sender, now);

  const result = checkSend({ tier: tierOf(user), amountKobo, largestGiftKobo: Math.max(...gifts), sentLast30dKobo });
  if (!result.ok) throw new GiftError("LIMIT_EXCEEDED", [sendLimitMessage(result, Boolean(sender.id))]);
}
import type { Db } from "../db/client.js";
import { InsufficientBalanceError, postDebit } from "../ledger/ledgerService.js";

// A gift to a handle nobody has claimed after this long goes back to the sender.
// 30 days is a starting value: confirm the window with Kora's compliance team.
export const UNCLAIMED_REFUND_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

// Finds paid gifts to handles that are still unclaimed, takes the money off the handle, and marks the gift
// REFUND_DUE so staff can send it back. Safe to run as often as you like: each gift moves once.
export async function sweepUnclaimedGifts(db: Db, now: Date = new Date(), afterDays = UNCLAIMED_REFUND_DAYS): Promise<{ moved: number }> {
  const cutoff = new Date(now.getTime() - afterDays * DAY_MS);
  const candidates = await db.gift.findMany({
    where: { status: "FUNDED", fundedAt: { lt: cutoff }, campaignId: null, recipient: { userId: null } },
    select: { id: true, amountKobo: true, recipientId: true },
    orderBy: { fundedAt: "asc" },
    take: 200,
  });

  let moved = 0;
  for (const gift of candidates) {
    try {
      const done = await db.$transaction(async (tx) => {
        // Re-check inside the transaction: the handle may have just been claimed
        const { count } = await tx.gift.updateMany({
          where: { id: gift.id, status: "FUNDED", recipient: { userId: null } },
          data: { status: "REFUND_DUE" },
        });
        if (count === 0) return false;
        await postDebit(tx, {
          identityId: gift.recipientId,
          amountKobo: gift.amountKobo,
          type: "GIFT_REFUND",
          refId: gift.id,
          idempotencyKey: `gift:${gift.id}:refund`,
        });
        return true;
      });
      if (done) moved += 1;
    } catch (error) {
      // Leave this gift as it was (the transaction rolled back) and carry on with the rest
      console.error("[refunds] could not move gift", gift.id, error instanceof InsufficientBalanceError ? "balance too low" : error instanceof Error ? error.message : "unknown error");
    }
  }
  return { moved };
}
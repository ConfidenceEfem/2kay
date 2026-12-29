import type { Db } from "../db/client.js";
import { giftFlagsFor, withdrawalFlagsFor } from "./rules.js";
import type { FlagDraft } from "./rules.js";

const DAY_MS = 24 * 60 * 60 * 1000;

async function save(db: Db, flags: FlagDraft[], subjectType: "GIFT" | "WITHDRAWAL", subjectId: string, identityId: string | null) {
  if (flags.length === 0) return;
  // skipDuplicates: looking at the same gift twice never makes a second flag
  await db.reviewFlag.createMany({
    data: flags.map((f) => ({ kind: f.kind, detail: f.detail, subjectType, subjectId, identityId })),
    skipDuplicates: true,
  });
}

// Looks at gifts that were just paid. Never throws: a problem here must not undo or delay a payment.
export async function recordGiftFlags(db: Db, giftIds: string[]): Promise<void> {
  try {
    for (const id of giftIds) {
      const gift = await db.gift.findUnique({
        where: { id },
        select: { id: true, amountKobo: true, senderId: true, senderEmail: true, recipientId: true, recipient: { select: { userId: true, user: { select: { email: true } } } } },
      });
      if (!gift) continue;

      const sameSenderGiftsIn24h = await db.gift.count({
        where: {
          recipientId: gift.recipientId,
          status: "FUNDED",
          fundedAt: { gte: new Date(Date.now() - DAY_MS) },
          OR: [{ senderEmail: { equals: gift.senderEmail, mode: "insensitive" } }, ...(gift.senderId ? [{ senderId: gift.senderId }] : [])],
        },
      });

      const owner = gift.recipient.userId;
      const selfGift = Boolean(
        owner && (gift.senderId === owner || gift.recipient.user?.email.toLowerCase() === gift.senderEmail.toLowerCase())
      );

      await save(db, giftFlagsFor({ amountKobo: gift.amountKobo, sameSenderGiftsIn24h, selfGift }), "GIFT", gift.id, gift.recipientId);
    }
  } catch (error) {
    console.error("[review] could not record flags for a gift:", error instanceof Error ? error.message : "unknown error");
  }
}

export async function recordWithdrawalFlags(db: Db, withdrawal: { id: string; amountKobo: number; identityId: string }): Promise<void> {
  try {
    await save(db, withdrawalFlagsFor(withdrawal.amountKobo), "WITHDRAWAL", withdrawal.id, withdrawal.identityId);
  } catch (error) {
    console.error("[review] could not record flags for a withdrawal:", error instanceof Error ? error.message : "unknown error");
  }
}
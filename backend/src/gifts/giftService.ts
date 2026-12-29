import { randomBytes } from "node:crypto";
import type { Db } from "../db/client.js";
import { postCredit } from "../ledger/ledgerService.js";
import { enforceSendLimit } from "../limits/sendLimits.js";
import { recordGiftFlags } from "../review/recordFlags.js";
import { tokensToKobo } from "./money.js";
import { createGiftSchema } from "./schemas.js";

export type GiftErrorCode = "INVALID_INPUT" | "GIFT_NOT_FOUND" | "LIMIT_EXCEEDED";

export class GiftError extends Error {
  constructor(
    public readonly code: GiftErrorCode,
    public readonly issues: string[] = []
  ) {
    super(code);
    this.name = "GiftError";
  }
}

export interface Sender {
  id: string | null; // null for a guest who has no account
  email: string;
}

// This reference is what Kora and our database use to recognise the payment
function newReference(): string {
  return `2kay_gift_${randomBytes(12).toString("hex")}`;
}

export async function createGift(db: Db, sender: Sender, input: unknown) {
  const parsed = createGiftSchema.safeParse(input);
  if (!parsed.success) {
    throw new GiftError("INVALID_INPUT", parsed.error.issues.map((issue) => issue.message));
  }

    const { platform, username, tokens, message, anonymous, senderName, paymentCurrency, campaignSlug } = parsed.data;

  await enforceSendLimit(db, sender, tokensToKobo(tokens));

  // The recipient does not need an account yet: a handle can hold a balance until they claim it
  // A gift for a fundraiser always goes to that fundraiser's handle, whatever else was sent
  const campaign = campaignSlug
    ? await db.campaign.findUnique({ where: { slug: campaignSlug }, select: { id: true, identityId: true, closedAt: true, endsAt: true } })
    : null;
  if (campaignSlug && (!campaign || campaign.closedAt || (campaign.endsAt && campaign.endsAt <= new Date()))) {
    throw new GiftError("INVALID_INPUT", ["This fundraiser has ended or doesn't exist"]);
  }

 
  const recipientId =
    campaign?.identityId ??
    (
      await db.socialIdentity.upsert({
        where: { platform_username: { platform, username } },
        create: { platform, username },
        update: {},
      })
    ).id;

  return db.gift.create({
    data: {
      tokens,
      amountKobo: tokensToKobo(tokens),
      message,
      anonymous,
      senderName,
      senderEmail: sender.email,
      senderId: sender.id,
      paymentCurrency,
      koraReference: newReference(),
         recipientId,
      campaignId: campaign?.id,
    },
    select: {
      id: true,
      koraReference: true,
      tokens: true,
      amountKobo: true,
      status: true,
      paymentCurrency: true,
      recipient: { select: { platform: true, username: true } },
    },
  });
}

export interface FundDetails {
  paymentAmount?: number; // minor units of the currency the sender paid in
  fxRate?: number;
}

export type FundResult =
  | { applied: true; giftId: string; balanceKobo: number }
  | { applied: false; giftId: string };

// Called when a payment is confirmed. Safe to call any number of times, even at the same moment:
// only the first call changes anything.
export async function fundGift(db: Db, koraReference: string, details: FundDetails = {}): Promise<FundResult> {
  const result = await fundGiftOnce(db, koraReference, details);
  if (result.applied) await recordGiftFlags(db, [result.giftId]); // after the payment is safe, and never able to undo it
  return result;
}

async function fundGiftOnce(db: Db, koraReference: string, details: FundDetails): Promise<FundResult> {
  return db.$transaction(async (tx) => {
    const gift = await tx.gift.findUnique({ where: { koraReference } });
    if (!gift) throw new GiftError("GIFT_NOT_FOUND");

    // A confirmed payment funds the gift even if we had marked it failed earlier
    const { count } = await tx.gift.updateMany({
      where: { id: gift.id, status: { in: ["PENDING", "FAILED"] } },
      data: {
        status: "FUNDED",
        fundedAt: new Date(),
        paymentAmount: details.paymentAmount,
        fxRate: details.fxRate,
      },
    });

    if (count === 0) return { applied: false, giftId: gift.id };

    const credit = await postCredit(tx, {
      identityId: gift.recipientId,
      amountKobo: gift.amountKobo,
      type: "GIFT_CREDIT",
      refId: gift.id,
      idempotencyKey: `gift:${gift.id}:credit`,
    });

    return { applied: true, giftId: gift.id, balanceKobo: credit.balanceKobo };
  });
}

// Marks a payment that failed. A gift that was already funded is never touched.
export async function failGift(db: Db, koraReference: string): Promise<boolean> {
  const { count } = await db.gift.updateMany({
    where: { koraReference, status: "PENDING" },
    data: { status: "FAILED" },
  });
  return count === 1;
}
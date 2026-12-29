import { randomBytes } from "node:crypto";
import type { Db } from "../db/client.js";
import { postCredit } from "../ledger/ledgerService.js";
import { enforceSendLimit } from "../limits/sendLimits.js";
import { recordGiftFlags } from "../review/recordFlags.js";
import { GiftError } from "./giftService.js";
import type { FundDetails, Sender } from "./giftService.js";
import { MAX_BULK_RECIPIENTS, MAX_BULK_TOKENS, tokensToKobo } from "./money.js";
import { createGiftSchema } from "./schemas.js";
import type { CreateGiftInput } from "./schemas.js";

// A bulk payment has its own reference, and Kora only ever sees this one
export const BULK_PREFIX = "2kay_bulk_";

const SHARED_FIELDS = new Set(["message", "anonymous", "senderName", "paymentCurrency"]);

export interface BulkGiftInput {
  recipients: Pick<CreateGiftInput, "platform" | "username" | "tokens">[];
  message?: string;
  anonymous: boolean;
  senderName?: string;
  paymentCurrency: string;
  totalTokens: number;
}

// Checks the whole request before anything is saved. One bad row stops the lot,
// and every problem names the row, so the sender can fix it in one go.
export function parseBulkGift(input: unknown): BulkGiftInput {
  const body = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const rows = Array.isArray(body.recipients) ? body.recipients : [];

  if (rows.length < 1) throw new GiftError("INVALID_INPUT", ["Add at least one person to send to"]);
  if (rows.length > MAX_BULK_RECIPIENTS) {
    throw new GiftError("INVALID_INPUT", [`You can send to at most ${MAX_BULK_RECIPIENTS} people at once`]);
  }

  const issues = new Set<string>();
  const recipients: BulkGiftInput["recipients"] = [];
  let shared: CreateGiftInput | undefined;
  const seen = new Set<string>();
  let totalTokens = 0;

  rows.forEach((row, index) => {
    const entry = (row && typeof row === "object" ? row : {}) as Record<string, unknown>;
    const parsed = createGiftSchema.safeParse({
      platform: entry.platform,
      username: entry.username,
      tokens: entry.tokens,
      message: body.message,
      anonymous: body.anonymous,
      senderName: body.senderName,
      paymentCurrency: body.paymentCurrency,
    });

    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        // Problems with the shared fields are the same on every row, so they are said once
        issues.add(SHARED_FIELDS.has(String(issue.path[0])) ? issue.message : `Person ${index + 1}: ${issue.message}`);
      }
      return;
    }

    shared ??= parsed.data;
    const key = `${parsed.data.platform}:${parsed.data.username}`;
    if (seen.has(key)) {
      issues.add(`Person ${index + 1}: @${parsed.data.username} is in the list twice`);
      return;
    }
    seen.add(key);

    totalTokens += parsed.data.tokens;
    recipients.push({ platform: parsed.data.platform, username: parsed.data.username, tokens: parsed.data.tokens });
  });

  if (totalTokens > MAX_BULK_TOKENS) {
    issues.add(`One bulk payment can be at most ${MAX_BULK_TOKENS} tokens in total`);
  }

  if (issues.size > 0 || !shared) throw new GiftError("INVALID_INPUT", [...issues]);

  return {
    recipients,
    message: shared.message,
    anonymous: shared.anonymous,
    senderName: shared.senderName,
    paymentCurrency: shared.paymentCurrency,
    totalTokens,
  };
}

const newReference = (prefix: string) => `${prefix}${randomBytes(12).toString("hex")}`;

export async function createBulkGift(db: Db, sender: Sender & { id: string }, input: unknown) {
  const bulk = parseBulkGift(input);

  // The cap applies to the whole payment, and to each gift inside it
  await enforceSendLimit(db, sender, bulk.recipients.map((r) => tokensToKobo(r.tokens)));

  // Recipients don't need an account yet: a handle can hold a balance until its owner claims it
  const identities = await Promise.all(
    bulk.recipients.map((r) =>
      db.socialIdentity.upsert({
        where: { platform_username: { platform: r.platform, username: r.username } },
        create: { platform: r.platform, username: r.username },
        update: {},
        select: { id: true },
      })
    )
  );

  // The batch and all its gifts are saved together, or not at all
  return db.giftBatch.create({
    data: {
      koraReference: newReference(BULK_PREFIX),
      totalKobo: tokensToKobo(bulk.totalTokens),
      senderEmail: sender.email,
      senderId: sender.id,
      paymentCurrency: bulk.paymentCurrency,
      gifts: {
        create: bulk.recipients.map((r, i) => ({
          tokens: r.tokens,
          amountKobo: tokensToKobo(r.tokens),
          message: bulk.message,
          anonymous: bulk.anonymous,
          senderName: bulk.senderName,
          senderEmail: sender.email,
          senderId: sender.id,
          paymentCurrency: bulk.paymentCurrency,
          koraReference: newReference("2kay_gift_"),
          recipientId: identities[i]!.id,
        })),
      },
    },
    select: {
      id: true,
      koraReference: true,
      totalKobo: true,
      status: true,
      paymentCurrency: true,
      gifts: {
        orderBy: { createdAt: "asc" },
        select: { tokens: true, amountKobo: true, recipient: { select: { platform: true, username: true } } },
      },
    },
  });
}

export type FundBatchResult = { applied: true; batchId: string; giftIds: string[] } | { applied: false; batchId: string };

// Called when the payment is confirmed. Safe to call any number of times, even at the same moment:
// only the first call changes anything, and then every gift is credited in that one step.
export async function fundBatch(db: Db, koraReference: string, details: FundDetails = {}): Promise<FundBatchResult> {
  const result = await fundBatchOnce(db, koraReference, details);
  if (result.applied) await recordGiftFlags(db, [...result.giftIds]);
  return result;
}

async function fundBatchOnce(db: Db, koraReference: string, details: FundDetails): Promise<FundBatchResult> {
  return db.$transaction(
    async (tx) => {
      const batch = await tx.giftBatch.findUnique({
        where: { koraReference },
        select: { id: true, gifts: { select: { id: true, recipientId: true, amountKobo: true } } },
      });
      if (!batch) throw new GiftError("GIFT_NOT_FOUND");

      // A confirmed payment funds the batch even if we had marked it failed earlier
      const now = new Date();
      const { count } = await tx.giftBatch.updateMany({
        where: { id: batch.id, status: { in: ["PENDING", "FAILED"] } },
        data: { status: "FUNDED", fundedAt: now, paymentAmount: details.paymentAmount },
      });
      if (count === 0) return { applied: false, batchId: batch.id } as const;

      await tx.gift.updateMany({
        where: { batchId: batch.id },
        data: { status: "FUNDED", fundedAt: now, fxRate: details.fxRate },
      });

      for (const gift of batch.gifts) {
        await postCredit(tx, {
          identityId: gift.recipientId,
          amountKobo: gift.amountKobo,
          type: "GIFT_CREDIT",
          refId: gift.id,
          idempotencyKey: `gift:${gift.id}:credit`,
        });
      }

      return { applied: true, batchId: batch.id, giftIds: batch.gifts.map((g) => g.id) } as const;
    },
    { timeout: 30_000 }
  );
}

// Marks a payment that failed. A batch that was already funded is never touched.
export async function failBatch(db: Db, koraReference: string): Promise<boolean> {
  return db.$transaction(async (tx) => {
    const batch = await tx.giftBatch.findUnique({ where: { koraReference }, select: { id: true } });
    if (!batch) return false;

    const { count } = await tx.giftBatch.updateMany({ where: { id: batch.id, status: "PENDING" }, data: { status: "FAILED" } });
    if (count === 0) return false;

    await tx.gift.updateMany({ where: { batchId: batch.id, status: "PENDING" }, data: { status: "FAILED" } });
    return true;
  });
}
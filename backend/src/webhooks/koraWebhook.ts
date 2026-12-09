import type { Db } from "../db/client.js";
import { failGift, fundGift } from "../gifts/giftService.js";
import type { FundDetails } from "../gifts/giftService.js";
import type { KoraClient } from "../kora/koraClient.js";
import { verifyCharge } from "../kora/verifyCharge.js";
import { settleWithdrawal } from "../withdrawals/withdrawalService.js";
import { BULK_PREFIX, failBatch } from "../gifts/bulkService.js";
import { handleBulkCharge } from "./bulkCharge.js";


export type WebhookOutcome =
  | "funded"
  | "already_funded"
  | "gift_failed"
  | "withdrawal_paid"
  | "withdrawal_refunded"
  | "already_settled"
  | "ignored" // not something we need to act on: tell Kora "got it"
  | "unconfirmed" // Kora can't confirm yet: ask Kora to retry later
  | "needs_review"; // something doesn't add up: nothing credited, a human should look

export interface KoraWebhookPayload {
  event: string;
  data: Record<string, unknown>;
}

export async function handleKoraWebhook(db: Db, kora: KoraClient, payload: KoraWebhookPayload,
  onGiftFunded?: (giftId: string) => void | Promise<void>,
   onBatchFunded?: (batchId: string) => void | Promise<void>
): Promise<WebhookOutcome> {
  const reference = typeof payload.data.reference === "string" ? payload.data.reference : undefined;
  if (!reference) return "ignored";

  if (payload.event === "charge.failed") {
        if (reference.startsWith(BULK_PREFIX)) return (await failBatch(db, reference)) ? "gift_failed" : "ignored";
    return (await failGift(db, reference)) ? "gift_failed" : "ignored";
  }

  if (payload.event === "transfer.success" || payload.event === "transfer.failed") {
    // The event is only a nudge: we ask Kora what really happened and settle on Kora's answer
    const settled = await settleWithdrawal(db, kora, reference);

    switch (settled) {
      case "paid":
        return "withdrawal_paid";
      case "refunded":
        return "withdrawal_refunded";
      case "already_final":
        return "already_settled";
      case "not_found":
        return "ignored";
      case "unconfirmed":
        return "unconfirmed";
    }
  }

  if (payload.event !== "charge.success") return "ignored";

  
  if (reference.startsWith(BULK_PREFIX)) return handleBulkCharge(db, kora, reference, onBatchFunded);

  const gift = await db.gift.findUnique({ where: { koraReference: reference } });
  if (!gift) return "ignored";

    if (gift.batchId) return "ignored"; 
  if (gift.status === "FUNDED") return "already_funded";

  // Never trust the webhook alone: ask Kora whether this payment really succeeded
  const charge = await verifyCharge(kora, reference);

  if (charge.status !== "success") {
    if (charge.status === "failed") {
      console.error(`[kora webhook] ${reference}: webhook said success but Kora says failed`);
      return "needs_review";
    }
    return "unconfirmed";
  }

  if (!Number.isFinite(charge.amount) || charge.amount <= 0) {
    console.error(`[kora webhook] ${reference}: Kora reported an unusable amount`);
    return "needs_review";
  }

  const paidMinor = Math.round(charge.amount * 100);
  let details: FundDetails = {};

  if (charge.currency === "NGN") {
    // Kora reports the naira value we collect: it must match the gift exactly
    if (paidMinor !== gift.amountKobo) {
      console.error(`[kora webhook] ${reference}: paid ${paidMinor} kobo but the gift is worth ${gift.amountKobo}`);
      return "needs_review";
    }
    if (gift.paymentCurrency === "NGN") details = { paymentAmount: paidMinor };
  } else if (charge.currency === gift.paymentCurrency) {
    // Kora reports what the sender paid in their own currency: record it and the rate
    details = { paymentAmount: paidMinor, fxRate: gift.amountKobo / 100 / charge.amount };
  } else {
    console.error(`[kora webhook] ${reference}: unexpected currency ${charge.currency}`);
    return "needs_review";
  }

   const result = await fundGift(db, reference, details);
  if (!result.applied) return "already_funded";

  // Runs in the background: emails must never slow down or break the payment
  if (onGiftFunded) {
    void Promise.resolve()
      .then(() => onGiftFunded(result.giftId))
      .catch((error: Error) => console.error(`[gift ${result.giftId}] notification failed: ${error.message}`));
  }

  return "funded";
}
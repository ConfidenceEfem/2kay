import type { Db } from "../db/client.js";
import { failGift } from "../gifts/giftService.js";
import type { KoraClient } from "../kora/koraClient.js";
import { confirmGiftCharge } from "../payments/chargeConfirmation.js";
import { koraCollections } from "../payments/koraCollections.js";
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

  return confirmGiftCharge(db, koraCollections(kora), reference, onGiftFunded);
}
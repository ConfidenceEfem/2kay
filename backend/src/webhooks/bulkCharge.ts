import type { Db } from "../db/client.js";
import { fundBatch } from "../gifts/bulkService.js";
import type { FundDetails } from "../gifts/giftService.js";
import type { KoraClient } from "../kora/koraClient.js";
import { verifyCharge } from "../kora/verifyCharge.js";
import type { WebhookOutcome } from "./koraWebhook.js";

// A confirmed bulk payment: the same checks as a single gift, against the batch total
export async function handleBulkCharge(
  db: Db,
  kora: KoraClient,
  reference: string,
  onBatchFunded?: (batchId: string) => void | Promise<void>
): Promise<WebhookOutcome> {
  const batch = await db.giftBatch.findUnique({ where: { koraReference: reference } });
  if (!batch) return "ignored";
  if (batch.status === "FUNDED") return "already_funded";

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
    if (paidMinor !== batch.totalKobo) {
      console.error(`[kora webhook] ${reference}: paid ${paidMinor} kobo but the batch is worth ${batch.totalKobo}`);
      return "needs_review";
    }
    if (batch.paymentCurrency === "NGN") details = { paymentAmount: paidMinor };
  } else if (charge.currency === batch.paymentCurrency) {
    details = { paymentAmount: paidMinor, fxRate: batch.totalKobo / 100 / charge.amount };
  } else {
    console.error(`[kora webhook] ${reference}: unexpected currency ${charge.currency}`);
    return "needs_review";
  }

  const result = await fundBatch(db, reference, details);
  if (!result.applied) return "already_funded";

  // Runs in the background: emails must never slow down or break the payment
  if (onBatchFunded) {
    void Promise.resolve()
      .then(() => onBatchFunded(result.batchId))
      .catch((error: Error) => console.error(`[batch ${result.batchId}] notification failed: ${error.message}`));
  }

  return "funded";
}
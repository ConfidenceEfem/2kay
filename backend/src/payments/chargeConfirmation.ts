import type { Db } from "../db/client.js";
import { fundBatch } from "../gifts/bulkService.js";
import { fundGift } from "../gifts/giftService.js";
import type { FundDetails } from "../gifts/giftService.js";
import type { ChargeDetails, Collections } from "./collections.js";

export type ChargeOutcome =
  | "funded"
  | "already_funded"
  | "ignored" // nothing of ours matches this reference
  | "unconfirmed" // the provider can't confirm yet: ask again later
  | "needs_review"; // something doesn't add up: nothing credited, a human should look

// Both kinds of payment (one gift, or a bulk batch) are checked the same way against what we expected to collect.
interface Expected {
  totalKobo: number;
  paymentCurrency: string;
}

// Works out what to record, or says why the payment can't be credited
function check(provider: string, reference: string, charge: ChargeDetails, expected: Expected): FundDetails | ChargeOutcome {
  if (charge.status !== "success") {
    if (charge.status === "failed") {
      console.error(`[${provider} webhook] ${reference}: webhook said success but ${provider} says failed`);
      return "needs_review";
    }
    return "unconfirmed";
  }

  if (!Number.isFinite(charge.amount) || charge.amount <= 0) {
    console.error(`[${provider} webhook] ${reference}: ${provider} reported an unusable amount`);
    return "needs_review";
  }

  const paidMinor = Math.round(charge.amount * 100);

  if (charge.currency === "NGN") {
    // The provider reports the naira value we collect: it must match exactly
    if (paidMinor !== expected.totalKobo) {
      console.error(`[${provider} webhook] ${reference}: paid ${paidMinor} kobo but expected ${expected.totalKobo}`);
      return "needs_review";
    }
    return expected.paymentCurrency === "NGN" ? { paymentAmount: paidMinor } : {};
  }

  if (charge.currency === expected.paymentCurrency) {
    // The provider reports what the sender paid in their own currency: record it and the rate
    return { paymentAmount: paidMinor, fxRate: expected.totalKobo / 100 / charge.amount };
  }

  console.error(`[${provider} webhook] ${reference}: unexpected currency ${charge.currency}`);
  return "needs_review";
}

const isOutcome = (value: FundDetails | ChargeOutcome): value is ChargeOutcome => typeof value === "string";

// A confirmed single-gift payment. Credits the gift once the provider itself confirms the amount.
export async function confirmGiftCharge(
  db: Db,
  collections: Collections,
  reference: string,
  onGiftFunded?: (giftId: string) => void | Promise<void>
): Promise<ChargeOutcome> {
  const gift = await db.gift.findUnique({ where: { koraReference: reference } });
  if (!gift) return "ignored";
  if (gift.batchId) return "ignored"; // paid as part of a bulk batch
  if (gift.status === "FUNDED") return "already_funded";

  const charge = await collections.verifyCharge(reference);
  const details = check(collections.name, reference, charge, { totalKobo: gift.amountKobo, paymentCurrency: gift.paymentCurrency });
  if (isOutcome(details)) return details;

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

// A confirmed bulk payment, checked against the batch total
export async function confirmBatchCharge(
  db: Db,
  collections: Collections,
  reference: string,
  onBatchFunded?: (batchId: string) => void | Promise<void>
): Promise<ChargeOutcome> {
  const batch = await db.giftBatch.findUnique({ where: { koraReference: reference } });
  if (!batch) return "ignored";
  if (batch.status === "FUNDED") return "already_funded";

  const charge = await collections.verifyCharge(reference);
  const details = check(collections.name, reference, charge, { totalKobo: batch.totalKobo, paymentCurrency: batch.paymentCurrency });
  if (isOutcome(details)) return details;

  const result = await fundBatch(db, reference, details);
  if (!result.applied) return "already_funded";

  if (onBatchFunded) {
    void Promise.resolve()
      .then(() => onBatchFunded(result.batchId))
      .catch((error: Error) => console.error(`[batch ${result.batchId}] notification failed: ${error.message}`));
  }

  return "funded";
}
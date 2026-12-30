import type { Db } from "../db/client.js";
import type { Collections } from "../payments/collections.js";
import { createBulkGift, failBatch } from "./bulkService.js";
import type { CheckoutUrls } from "./giftCheckout.js";
import type { Sender } from "./giftService.js";

export async function startBulkCheckout(
  db: Db,
  collections: Collections,
  sender: Sender & { id: string },
  input: unknown,
  urls: CheckoutUrls
) {
  const batch = await createBulkGift(db, sender, input);

  try {
    const checkout = await collections.initializeCheckout({
      reference: batch.koraReference,
      amountKobo: batch.totalKobo,
      paymentCurrency: batch.paymentCurrency,
      customerEmail: sender.email,
      narration: `2kay bulk gift: ${batch.gifts.length} people`,
      ...urls,
    });

    return { batch, checkoutUrl: checkout.checkoutUrl };
  } catch (error) {
    await failBatch(db, batch.koraReference);
    throw error;
  }
}
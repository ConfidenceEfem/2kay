import type { Db } from "../db/client.js";
import { initializeCheckout } from "../kora/checkout.js";
import type { KoraClient } from "../kora/koraClient.js";
import { createBulkGift, failBatch } from "./bulkService.js";
import type { CheckoutUrls } from "./giftCheckout.js";
import type { Sender } from "./giftService.js";

export async function startBulkCheckout(
  db: Db,
  kora: KoraClient,
  sender: Sender & { id: string },
  input: unknown,
  urls: CheckoutUrls
) {
  const batch = await createBulkGift(db, sender, input);

  try {
    const checkout = await initializeCheckout(kora, {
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
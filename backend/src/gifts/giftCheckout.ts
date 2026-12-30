import type { Db } from "../db/client.js";
import type { Collections } from "../payments/collections.js";
import { createGift, failGift } from "./giftService.js";
import type { Sender } from "./giftService.js";

export interface CheckoutUrls {
  redirectUrl: string;
  notificationUrl: string;
}

export async function startGiftCheckout(db: Db, collections: Collections, sender: Sender, input: unknown, urls: CheckoutUrls) {
  const gift = await createGift(db, sender, input);

  try {
    const checkout = await collections.initializeCheckout({
      reference: gift.koraReference,
      amountKobo: gift.amountKobo,
      paymentCurrency: gift.paymentCurrency,
      customerEmail: sender.email,
      narration: `2kay gift: ${gift.tokens} tokens`,
      ...urls,
    });

    return { gift, checkoutUrl: checkout.checkoutUrl };
  } catch (error) {
    await failGift(db, gift.koraReference);
    throw error;
  }
}
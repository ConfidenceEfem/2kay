import { KoraApiError } from "./koraClient.js";
import type { KoraClient } from "./koraClient.js";

// Every gift is worth a fixed naira amount, and that is what we collect and settle
const SETTLEMENT_CURRENCY = "NGN";

export interface CheckoutParams {
  reference: string;
  amountKobo: number;
  paymentCurrency: string; // what the sender pays in
  customerEmail: string;
  narration: string;
  redirectUrl: string; // where Kora sends the sender after paying (adds ?reference=...)
  notificationUrl: string; // where Kora sends the webhook
}

interface InitializeResponse {
  reference?: string;
  checkout_url?: string;
}

export async function initializeCheckout(
  kora: KoraClient,
  params: CheckoutParams
): Promise<{ checkoutUrl: string; reference: string }> {
  if (!Number.isInteger(params.amountKobo) || params.amountKobo <= 0 || params.amountKobo % 100 !== 0) {
    throw new Error("INVALID_AMOUNT");
  }

  const body = {
    reference: params.reference,
    amount: params.amountKobo / 100, // Kora takes naira (assumed: confirm in the sandbox)
    currency: SETTLEMENT_CURRENCY,
    narration: params.narration,
    customer: { email: params.customerEmail },
    redirect_url: params.redirectUrl,
    notification_url: params.notificationUrl,
    // Only needed when the sender pays in a different currency: Kora converts at a live rate
    ...(params.paymentCurrency !== SETTLEMENT_CURRENCY && {
      payment_currency: params.paymentCurrency,
      settlement_currency: SETTLEMENT_CURRENCY,
    }),
  };

  const data = await kora.post<InitializeResponse>("/charges/initialize", body);

  if (!data?.checkout_url) {
    throw new KoraApiError("Kora did not return a checkout link", 502, data);
  }

  return { checkoutUrl: data.checkout_url, reference: params.reference };
}
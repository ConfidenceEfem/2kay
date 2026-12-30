// What 2kay needs from whoever takes the sender's money. Each provider (Kora, Flutterwave) is one adapter
// behind this, so nothing else in the app needs to know which provider is in use.

export interface CheckoutParams {
  reference: string; // our own reference for the payment
  amountKobo: number; // what the recipient is credited, in naira
  paymentCurrency: string; // what the sender pays in
  customerEmail: string;
  narration: string;
  redirectUrl: string; // where the sender lands after paying (the provider adds ?reference=...)
  notificationUrl: string; // where the provider sends its webhook
}

export type ChargeStatus = "success" | "failed" | "pending";

export interface ChargeDetails {
  status: ChargeStatus;
  amount: number; // major units (naira, not kobo) in `currency`
  currency: string;
}

export interface Collections {
  readonly name: string; // "kora", "flutterwave": used in log lines
  initializeCheckout(params: CheckoutParams): Promise<{ checkoutUrl: string; reference: string }>;
  // Asks the provider directly whether a payment succeeded: we never rely on a webhook alone
  verifyCharge(reference: string): Promise<ChargeDetails>;
}
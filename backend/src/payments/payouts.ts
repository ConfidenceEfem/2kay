import type { AccountLookup } from "../kora/bankAccount.js";
import { resolveBankAccount } from "../kora/bankAccount.js";
import { getConversionQuote, initiateConversion } from "../kora/conversion.js";
import type { ConversionParams, ConversionQuote, ConversionResult, QuoteParams } from "../kora/conversion.js";
import type { KoraClient } from "../kora/koraClient.js";
import { submitPayout, verifyPayout } from "../kora/payout.js";
import type { PayoutParams, PayoutStatus, PayoutSubmission } from "../kora/payout.js";

export type { AccountLookup, ConversionParams, ConversionQuote, ConversionResult, PayoutParams, PayoutStatus, PayoutSubmission, QuoteParams };

export interface Bank {
  name: string;
  code: string;
}

// What 2kay needs from whoever sends money out to banks and mobile wallets.
// Each provider (Kora, Flutterwave) is one adapter behind this.
export interface Payouts {
  readonly name: string; // "kora", "flutterwave": used in log lines
  submit(params: PayoutParams): Promise<PayoutSubmission>;
  // Asks the provider what became of a payout. "unknown" means we could not tell: callers keep holding the money.
  verify(reference: string): Promise<PayoutStatus>;
  resolveBankAccount(lookup: AccountLookup): Promise<{ accountName: string }>;
  listBanks(country: "NG"): Promise<Bank[]>;
  // Naira to a foreign currency: a rate the person sees before they confirm...
  quote(params: QuoteParams, now?: Date): Promise<ConversionQuote>;
  // ...and locking it in. Some providers convert inside the payout itself, so this can be a no-op.
  convert(params: ConversionParams, now?: Date): Promise<ConversionResult>;
}

export function koraPayouts(kora: KoraClient): Payouts {
  return {
    name: "kora",
    submit: (params) => submitPayout(kora, params),
    verify: (reference) => verifyPayout(kora, reference),
    resolveBankAccount: (lookup) => resolveBankAccount(kora, lookup),
    listBanks: async (country) => (await kora.listBanks(country)).map(({ name, code }) => ({ name, code })),
    quote: (params, now) => getConversionQuote(kora, params, now),
    convert: (params, now) => initiateConversion(kora, params, now),
  };
}

// Kora's own client is accepted anywhere a Payouts is, so code written before the provider layer keeps working
export type PayoutsSource = Payouts | KoraClient;

export function asPayouts(source: PayoutsSource): Payouts {
  return "submit" in source && "verify" in source ? source : koraPayouts(source);
}
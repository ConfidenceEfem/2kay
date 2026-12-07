import { koraRouter, ok } from "./koraHttp.js";
import type { Reply } from "./koraHttp.js";
import { processing } from "./fixtures.js";

// 20 tokens = ₦2,000 = GHS 14.00 at 0.007
export const ratesReply: Reply = {
  status: 200,
  body: ok({
    from_currency: "NGN",
    to_currency: "GHS",
    from_amount: 2000,
    to_amount: 14,
    rate: 0.007,
    reference: "rate_1",
    expiry_in_seconds: 60,
  }),
};

export const convertedReply: Reply = {
  status: 200,
  body: ok({ reference: "conv_1", status: "success", converted_amount: 14, source_amount: 2000, exchange_rate: 0.007 }),
};

// A fake Kora for foreign withdrawals: rates, conversion, payout and payout lookup
export function foreignKora(options: { rates?: Reply; conversion?: Reply; disburse?: Reply; verify?: Reply } = {}) {
  return koraRouter({
    "POST /conversions/rates": () => options.rates ?? ratesReply,
    "POST /conversions": () => options.conversion ?? convertedReply,
    "POST /transactions/disburse": () => options.disburse ?? processing,
    "GET /transactions/*": () => options.verify ?? processing,
  });
}
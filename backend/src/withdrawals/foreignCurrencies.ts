// The currencies a person can withdraw to, as mobile money. Operator slugs come from Kora's docs.
export const FOREIGN_PAYOUTS = {
  GHS: {
    country: "Ghana",
    operators: ["mtn-gh"],
    numberPattern: /^233\d{9}$/,
    numberExample: "233244300001",
    minAmount: 10, // the smallest payout Kora's examples show
  },
  KES: {
    country: "Kenya",
    operators: ["safaricom-ke"],
    numberPattern: /^254\d{9}$/,
    numberExample: "254712345678",
    minAmount: 10,
  },
} as const;

export type ForeignCurrency = keyof typeof FOREIGN_PAYOUTS;

export function isForeignCurrency(value: string): value is ForeignCurrency {
  return Object.prototype.hasOwnProperty.call(FOREIGN_PAYOUTS, value);
}

// Mobile money accounts cannot be name-checked, so each foreign withdrawal is capped (50 tokens = ₦5,000)
export const MAX_FOREIGN_WITHDRAWAL_TOKENS = 50;
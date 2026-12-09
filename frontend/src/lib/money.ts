export const NAIRA_PER_TOKEN = 100; // 1 token is worth ₦100
export const MIN_TOKENS = 1;
export const MAX_TOKENS = 500;

export const QUICK_TOKENS = [5, 10, 20, 50] as const;

export function formatNaira(naira: number): string {
  return `₦${naira.toLocaleString("en-NG", { maximumFractionDigits: 2 })}`;
}

export interface Currency {
  code: string;
  symbol: string;
  name: string;
}

// The currencies a sender can pay in. Remove any your Kora account has not enabled yet.
const ALL_CURRENCIES: Currency[] = [
  { code: "NGN", symbol: "₦", name: "Nigerian naira" },
  { code: "USD", symbol: "$", name: "US dollar" },
  { code: "GBP", symbol: "£", name: "British pound" },
  { code: "EUR", symbol: "€", name: "Euro" },
  { code: "GHS", symbol: "GH₵", name: "Ghanaian cedi" },
  { code: "KES", symbol: "KSh", name: "Kenyan shilling" },
];

// Foreign payments need Kora to enable currency conversion on the account.
// Set VITE_FOREIGN_PAYMENTS=on (in Vercel too) the day they do.
const foreignOn = import.meta.env.VITE_FOREIGN_PAYMENTS === "on";
export const PAY_CURRENCIES: Currency[] = foreignOn ? ALL_CURRENCIES : ALL_CURRENCIES.filter((c) => c.code === "NGN");
// Flip this to "USD" once foreign payments are switched on in Kora
export const DEFAULT_CURRENCY = "NGN";


export const MAX_BULK_RECIPIENTS = 25; // people in one bulk payment
export const MAX_BULK_TOKENS = 2000; // ₦200,000 in one bulk payment
export const KOBO_PER_TOKEN = 10_000; // 1 token = ₦100
export const MAX_TOKENS_PER_GIFT = 500; // ₦50,000

export function tokensToKobo(tokens: number): number {
  if (!Number.isInteger(tokens) || tokens <= 0) throw new Error("INVALID_TOKENS");
  return tokens * KOBO_PER_TOKEN;
}


export const MAX_BULK_RECIPIENTS = 25; // people in one bulk payment
export const MAX_BULK_TOKENS = 2_000; // ₦200,000 in one bulk payment
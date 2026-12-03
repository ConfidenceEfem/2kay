export const KOBO_PER_TOKEN = 10_000; // 1 token = ₦100
export const MAX_TOKENS_PER_GIFT = 500; // ₦50,000

export function tokensToKobo(tokens: number): number {
  if (!Number.isInteger(tokens) || tokens <= 0) throw new Error("INVALID_TOKENS");
  return tokens * KOBO_PER_TOKEN;
}
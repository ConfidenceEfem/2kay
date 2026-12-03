import { z } from "zod";
import { KoraApiError } from "./koraClient.js";
import type { KoraClient } from "./koraClient.js";

const lookupSchema = z.object({
  bankCode: z.string().regex(/^\d{3,6}$/, "Invalid bank code"),
  accountNumber: z.string().regex(/^\d{10}$/, "A Nigerian account number is 10 digits"),
});

export type AccountLookup = z.infer<typeof lookupSchema>;

// Finds the real name on a bank account so we can compare it to the verified person's name
export async function resolveBankAccount(kora: KoraClient, lookup: AccountLookup): Promise<{ accountName: string }> {
  const { bankCode, accountNumber } = lookupSchema.parse(lookup);

  const data = await kora.post<{ account_name?: unknown }>("/misc/banks/resolve", {
    bank: bankCode,
    account: accountNumber,
    currency: "NGN",
  });

  if (typeof data?.account_name !== "string" || data.account_name.trim() === "") {
    throw new KoraApiError("Kora did not return an account name", 502, data);
  }

  return { accountName: data.account_name.trim() };
}
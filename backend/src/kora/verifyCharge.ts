import { KoraApiError } from "./koraClient.js";
import type { KoraClient } from "./koraClient.js";

export interface ChargeDetails {
  status: string; // success | processing | failed | pending
  amount: number; // in the currency below, as Kora reports it
  currency: string;
}

interface ChargeResponse {
  status?: unknown;
  amount?: unknown;
  currency?: unknown;
}

// Asks Kora directly about a payment, so we never rely on the webhook alone
export async function verifyCharge(kora: KoraClient, reference: string): Promise<ChargeDetails> {
  const data = await kora.get<ChargeResponse>(`/charges/${encodeURIComponent(reference)}`);

  if (!data || typeof data.status !== "string") {
    throw new KoraApiError("Kora returned an unexpected charge response", 502, data);
  }

  return {
    status: data.status,
    amount: Number(data.amount),
    currency: typeof data.currency === "string" ? data.currency : "",
  };
}
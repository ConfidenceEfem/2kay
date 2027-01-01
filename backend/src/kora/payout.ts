import { PaymentProviderError } from "../payments/errors.js";
import type { KoraClient } from "./koraClient.js";

export interface PayoutParams {
  reference: string; // unique per withdrawal, at least 5 characters
  amount: number; // in the payout currency, as a normal amount like 500.25
  currency: string;
  // Either a bank account...
  bankCode?: string;
  accountNumber?: string;
  // ...or a mobile money wallet
  mobileMoney?: { operator: string; number: string };
  customerName: string;
  customerEmail: string;
  narration: string;
  notificationUrl?: string;
}

export type PayoutStatus = "success" | "failed" | "processing" | "unknown";

export type PayoutSubmission =
  | { kind: "submitted"; status: PayoutStatus } // Kora accepted it: money is on its way (or done)
  | { kind: "rejected"; message: string } // Kora clearly refused: nothing was sent, a refund is safe
  | { kind: "uncertain" }; // we don't know if it was sent: DO NOT refund, ask Kora first

// Kora says a 502/504 does not mean the payout failed. Only a clear refusal counts as one.
// 408 (timeout) is ambiguous, so it is treated as uncertain too.
export function isDefiniteRejection(error: PaymentProviderError): boolean {
  return error.status !== 0 && error.status < 500 && error.status !== 408;
}

export function normalizePayoutStatus(raw: unknown): PayoutStatus {
  switch (typeof raw === "string" ? raw.toLowerCase() : "") {
    case "success":
    case "successful":
      return "success";
    case "failed":
    case "failure":
      return "failed";
    case "processing":
    case "pending":
    case "initiated":
      return "processing";
    default:
      return "unknown";
  }
}

function destinationFor(params: PayoutParams) {
  const common = {
    amount: Math.round(params.amount * 100) / 100, // two decimal places
    currency: params.currency,
    narration: params.narration,
    customer: { name: params.customerName, email: params.customerEmail },
  };

  if (params.mobileMoney) {
    return {
      type: "mobile_money",
      ...common,
      mobile_money: { operator: params.mobileMoney.operator, mobile_number: params.mobileMoney.number },
    };
  }

  if (!params.bankCode || !params.accountNumber) throw new Error("INVALID_DESTINATION");

  return {
    type: "bank_account",
    ...common,
    bank_account: { bank: params.bankCode, account: params.accountNumber },
  };
}

export async function submitPayout(kora: KoraClient, params: PayoutParams): Promise<PayoutSubmission> {
  if (params.reference.length < 5) throw new Error("INVALID_REFERENCE");
  if (!Number.isFinite(params.amount) || params.amount <= 0) throw new Error("INVALID_AMOUNT");

  const body = {
    reference: params.reference,
    destination: destinationFor(params),
    ...(params.notificationUrl && { notification_url: params.notificationUrl }),
  };

  try {
    const data = await kora.post<{ status?: unknown }>("/transactions/disburse", body);
    return { kind: "submitted", status: normalizePayoutStatus(data?.status) };
  } catch (error) {
    if (!(error instanceof PaymentProviderError)) throw error; // a bug in our code is not a payout answer

    return isDefiniteRejection(error) ? { kind: "rejected", message: error.message } : { kind: "uncertain" };
  }
}

// Asks Kora what became of a payout. The path is not in the docs I could read: confirm it in the sandbox.
// Anything we don't recognise comes back as "unknown", which callers must treat as "still uncertain".
export async function verifyPayout(kora: KoraClient, reference: string): Promise<PayoutStatus> {
  const data = await kora.get<{ status?: unknown }>(`/transactions/${encodeURIComponent(reference)}`);
  return normalizePayoutStatus(data?.status);
}
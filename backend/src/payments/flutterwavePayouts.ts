import { z } from "zod";
import { PaymentProviderError } from "./errors.js";
import type { FlutterwaveClient } from "./flutterwaveClient.js";
import type { Bank, Payouts, PayoutStatus } from "./payouts.js";

const HOME_CURRENCY = "NGN";
const QUOTE_LIFETIME_MS = 2 * 60 * 1000; // Flutterwave publishes no expiry: the rate is only an estimate we show for two minutes

// 2kay's operator names (from the withdrawal form) to Flutterwave's mobile money codes
const OPERATOR_CODES: Record<string, string> = {
  "mtn-gh": "MTN", // Ghana
  "safaricom-ke": "MPS", // Kenya, M-Pesa
};

const accountLookupSchema = z.object({
  bankCode: z.string().regex(/^\d{3,6}$/, "Invalid bank code"),
  accountNumber: z.string().regex(/^\d{10}$/, "A Nigerian account number is 10 digits"),
});

export function normalizeFlutterwaveTransferStatus(raw: unknown): PayoutStatus {
  switch (typeof raw === "string" ? raw.toUpperCase() : "") {
    case "SUCCESSFUL":
      return "success";
    case "FAILED":
      return "failed";
    case "NEW":
    case "PENDING":
    case "QUEUED":
    case "PROCESSING":
      return "processing";
    default:
      return "unknown";
  }
}

interface TransferData {
  status?: unknown;
  reference?: unknown;
}

export function flutterwavePayouts(client: FlutterwaveClient): Payouts {
  // Money may have left even though we got an error back, unless the provider clearly refused
  const isDefiniteRejection = (error: PaymentProviderError) => error.status !== 0 && error.status < 500 && error.status !== 408;

  return {
    name: "flutterwave",

    async submit(params) {
      if (params.reference.length < 5) throw new Error("INVALID_REFERENCE");
      if (!Number.isFinite(params.amount) || params.amount <= 0) throw new Error("INVALID_AMOUNT");

      let destination: { account_bank: string; account_number: string };
      if (params.mobileMoney) {
        const code = OPERATOR_CODES[params.mobileMoney.operator];
        if (!code) throw new Error("INVALID_DESTINATION");
        destination = { account_bank: code, account_number: params.mobileMoney.number };
      } else if (params.bankCode && params.accountNumber) {
        destination = { account_bank: params.bankCode, account_number: params.accountNumber };
      } else {
        throw new Error("INVALID_DESTINATION");
      }

      try {
        const data = await client.post<TransferData>("/v3/transfers", {
          ...destination,
          amount: Math.round(params.amount * 100) / 100,
          currency: params.currency,
          debit_currency: HOME_CURRENCY, // all of 2kay's money is held in naira
          reference: params.reference,
          narration: params.narration,
          beneficiary_name: params.customerName,
        });
        return { kind: "submitted", status: normalizeFlutterwaveTransferStatus(data?.status) === "unknown" ? "processing" : normalizeFlutterwaveTransferStatus(data?.status) };
      } catch (error) {
        if (!(error instanceof PaymentProviderError)) throw error; // a bug in our code is not a payout answer
        // Flutterwave refuses a repeated reference. That means the first request went through: it is not a refusal.
        if (/already exists/i.test(error.message)) return { kind: "submitted", status: "processing" };
        return isDefiniteRejection(error) ? { kind: "rejected", message: error.message } : { kind: "uncertain" };
      }
    },

    async verify(reference) {
      // Looked up by our own reference. The path and filter should be confirmed against the sandbox.
      const list = await client.get<TransferData[]>(`/v3/transfers?reference=${encodeURIComponent(reference)}`);
      const match = Array.isArray(list) ? list.find((transfer) => transfer?.reference === reference) : undefined;
      return match ? normalizeFlutterwaveTransferStatus(match.status) : "unknown";
    },

    async resolveBankAccount(lookup) {
      const { bankCode, accountNumber } = accountLookupSchema.parse(lookup);
      const data = await client.post<{ account_name?: unknown }>("/v3/accounts/resolve", {
        account_number: accountNumber,
        account_bank: bankCode,
      });
      if (typeof data?.account_name !== "string" || data.account_name.trim() === "") {
        throw new PaymentProviderError("Flutterwave did not return an account name", 502, data);
      }
      return { accountName: data.account_name.trim() };
    },

    async listBanks(country) {
      const data = await client.get<{ name?: unknown; code?: unknown }[]>(`/v3/banks/${encodeURIComponent(country)}`);
      if (!Array.isArray(data)) throw new PaymentProviderError("Flutterwave returned an unexpected bank list", 502, data);
      return data
        .filter((bank): bank is { name: string; code: string } => typeof bank?.name === "string" && typeof bank?.code === "string")
        .map<Bank>(({ name, code }) => ({ name, code }));
    },

    async quote(params, now = new Date()) {
      if (!/^[A-Z]{3}$/.test(params.toCurrency) || params.toCurrency === HOME_CURRENCY) throw new Error("INVALID_CURRENCY");
      if (!Number.isInteger(params.amountKobo) || params.amountKobo <= 0) throw new Error("INVALID_AMOUNT");

      // Flutterwave prices a wanted amount of the destination currency: ask for one unit to learn the naira price of it
      const data = await client.get<{ source?: { amount?: unknown }; destination?: { amount?: unknown } }>(
        `/v3/transfers/rates?amount=1&destination_currency=${params.toCurrency}&source_currency=${HOME_CURRENCY}`
      );
      const nairaPerUnit = Number(data?.source?.amount) / Number(data?.destination?.amount ?? 1);
      if (!Number.isFinite(nairaPerUnit) || nairaPerUnit <= 0) {
        throw new PaymentProviderError("Flutterwave returned an unusable exchange rate", 502, data);
      }

      const toAmount = Math.floor((params.amountKobo / 100 / nairaPerUnit) * 100) / 100;
      if (toAmount <= 0) throw new PaymentProviderError("The amount is too small to convert", 502);

      return {
        rateReference: `fw_rate_${params.reference}`,
        rate: 1 / nairaPerUnit,
        toAmount,
        expiresAt: new Date(now.getTime() + QUOTE_LIFETIME_MS),
      };
    },

    // Flutterwave converts inside the transfer itself, at its live rate, so there is nothing to lock in here
    async convert(params, now = new Date()) {
      if (now >= params.quote.expiresAt) throw new Error("QUOTE_EXPIRED");
      return { reference: params.quote.rateReference, status: "success", convertedAmount: params.quote.toAmount };
    },
  };
}
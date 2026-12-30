import { PaymentProviderError } from "./errors.js";
import type { ChargeStatus, Collections } from "./collections.js";
import type { FlutterwaveClient } from "./flutterwaveClient.js";

const NAIRA = "NGN";

interface PaymentLink {
  link?: string;
}

interface Transaction {
  status?: unknown; // successful | failed | pending
  amount?: unknown;
  currency?: unknown;
  tx_ref?: unknown;
}

function toStatus(status: unknown): ChargeStatus {
  if (status === "successful") return "success";
  if (status === "failed") return "failed";
  return "pending";
}

// Flutterwave's webhook address is set once in its dashboard, so params.notificationUrl is not sent here.
export function flutterwaveCollections(client: FlutterwaveClient): Collections {
  return {
    name: "flutterwave",

    async initializeCheckout(params) {
      if (!Number.isInteger(params.amountKobo) || params.amountKobo <= 0 || params.amountKobo % 100 !== 0) {
        throw new Error("INVALID_AMOUNT");
      }
      if (params.paymentCurrency !== NAIRA) {
        // Paying in another currency needs a conversion rate we do not fetch yet
        throw new PaymentProviderError(`Flutterwave checkout is naira only for now (asked for ${params.paymentCurrency})`, 400);
      }

      const data = await client.post<PaymentLink>("/v3/payments", {
        tx_ref: params.reference,
        amount: params.amountKobo / 100,
        currency: NAIRA,
        redirect_url: params.redirectUrl,
        customer: { email: params.customerEmail },
        customizations: { title: "2kay", description: params.narration },
      });

      if (!data?.link) throw new PaymentProviderError("Flutterwave did not return a checkout link", 502, data);

      return { checkoutUrl: data.link, reference: params.reference };
    },

    async verifyCharge(reference) {
      let data: Transaction | null;

      try {
        data = await client.get<Transaction>(`/v3/transactions/verify_by_reference?tx_ref=${encodeURIComponent(reference)}`);
      } catch (error) {
        // No payment attempt has reached Flutterwave yet for this reference: that is "not paid yet", not a fault
        if (error instanceof PaymentProviderError && (error.status === 404 || /no transaction/i.test(error.message))) {
          return { status: "pending", amount: 0, currency: "" };
        }
        throw error;
      }

      if (!data || typeof data.status !== "string") {
        throw new PaymentProviderError("Flutterwave returned an unexpected transaction response", 502, data);
      }

      // The lookup is by reference: make sure the answer really is about this payment
      if (typeof data.tx_ref === "string" && data.tx_ref !== reference) {
        throw new PaymentProviderError("Flutterwave answered about a different payment", 502);
      }

      return {
        status: toStatus(data.status),
        amount: Number(data.amount),
        currency: typeof data.currency === "string" ? data.currency : "",
      };
    },
  };
}
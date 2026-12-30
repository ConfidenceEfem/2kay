import { initializeCheckout } from "../kora/checkout.js";
import type { KoraClient } from "../kora/koraClient.js";
import { verifyCharge } from "../kora/verifyCharge.js";
import type { ChargeStatus, Collections } from "./collections.js";

// Kora's statuses are success | processing | failed | pending. Anything not final counts as pending.
function toStatus(status: string): ChargeStatus {
  if (status === "success") return "success";
  if (status === "failed") return "failed";
  return "pending";
}

export function koraCollections(kora: KoraClient): Collections {
  return {
    name: "kora",
    initializeCheckout: (params) => initializeCheckout(kora, params),
    async verifyCharge(reference) {
      const charge = await verifyCharge(kora, reference);
      return { status: toStatus(charge.status), amount: charge.amount, currency: charge.currency };
    },
  };
}
import type { Db } from "../db/client.js";
import type { KoraClient } from "../kora/koraClient.js";
import { confirmBatchCharge } from "../payments/chargeConfirmation.js";
import { koraCollections } from "../payments/koraCollections.js";
import type { WebhookOutcome } from "./koraWebhook.js";

// A confirmed bulk payment: the same checks as a single gift, against the batch total
export function handleBulkCharge(
  db: Db,
  kora: KoraClient,
  reference: string,
  onBatchFunded?: (batchId: string) => void | Promise<void>
): Promise<WebhookOutcome> {
  return confirmBatchCharge(db, koraCollections(kora), reference, onBatchFunded);
}
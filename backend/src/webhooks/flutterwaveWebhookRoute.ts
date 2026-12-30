import { createHash, timingSafeEqual } from "node:crypto";
import { Router } from "express";
import type { Db } from "../db/client.js";
import { BULK_PREFIX } from "../gifts/bulkService.js";
import { confirmBatchCharge, confirmGiftCharge } from "../payments/chargeConfirmation.js";
import type { Collections } from "../payments/collections.js";

// Flutterwave sends the secret hash you chose in its dashboard in the "verif-hash" header
export function verifyFlutterwaveHash(header: string | undefined, secretHash: string): boolean {
  if (typeof header !== "string" || header.length === 0) return false;
  // Hash both sides first so the comparison is constant time whatever their lengths
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(header), digest(secretHash));
}

export interface FlutterwaveWebhookDeps {
  db: Db;
  collections: Collections;
  secretHash: string;
  onGiftFunded?: (giftId: string) => void | Promise<void>;
  onBatchFunded?: (batchId: string) => void | Promise<void>;
}

export function createFlutterwaveWebhookRouter({ db, collections, secretHash, onGiftFunded, onBatchFunded }: FlutterwaveWebhookDeps): Router {
  const router = Router();

  router.post("/flutterwave", async (req, res, next) => {
    if (!verifyFlutterwaveHash(req.header("verif-hash"), secretHash)) {
      res.status(401).json({ error: { code: "INVALID_SIGNATURE", message: "Invalid signature" } });
      return;
    }

    const body = req.body as { event?: unknown; data?: { tx_ref?: unknown; status?: unknown } } | undefined;
    const reference = body?.data?.tx_ref;

    // Only a finished, successful card or bank payment matters. A failed attempt can be retried on the same page,
    // so it does not fail the gift. Anything else is acknowledged and left alone.
    if (body?.event !== "charge.completed" || typeof reference !== "string" || body.data?.status !== "successful") {
      res.status(200).json({ outcome: "ignored" });
      return;
    }

    try {
      // The webhook is only a nudge: the payment is confirmed by asking Flutterwave directly
      const outcome = reference.startsWith(BULK_PREFIX)
        ? await confirmBatchCharge(db, collections, reference, onBatchFunded)
        : await confirmGiftCharge(db, collections, reference, onGiftFunded);

      res.status(outcome === "unconfirmed" ? 503 : 200).json({ outcome });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
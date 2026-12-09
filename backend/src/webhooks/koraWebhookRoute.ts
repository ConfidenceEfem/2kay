import { Router } from "express";
import type { Db } from "../db/client.js";
import type { KoraClient } from "../kora/koraClient.js";
import { verifyKoraSignature } from "../kora/webhookSignature.js";
import { handleKoraWebhook } from "./koraWebhook.js";

export interface KoraWebhookDeps {
  db: Db;
  kora: KoraClient;
  secretKey: string;
  onBatchFunded?: (batchId: string) => void | Promise<void>;
  onGiftFunded?: (giftId: string) => void | Promise<void>;
}

export function createKoraWebhookRouter({ db, kora, secretKey,onGiftFunded,onBatchFunded }: KoraWebhookDeps): Router {
  const router = Router();

  router.post("/kora", async (req, res, next) => {
    const body = req.body as { event?: unknown; data?: unknown } | undefined;

    if (!body || !verifyKoraSignature(body.data, req.header("x-korapay-signature"), secretKey)) {
      res.status(401).json({ error: { code: "INVALID_SIGNATURE", message: "Invalid signature" } });
      return;
    }

    if (typeof body.event !== "string" || typeof body.data !== "object" || body.data === null) {
      res.status(400).json({ error: { code: "INVALID_PAYLOAD", message: "Unexpected webhook payload" } });
      return;
    }

    try {
           const outcome = await handleKoraWebhook(
        db,
        kora,
        { event: body.event, data: body.data as Record<string, unknown> },
        onGiftFunded,
        onBatchFunded
      );

      // Kora retries on anything other than 200, so "not confirmed yet" asks for a retry
      res.status(outcome === "unconfirmed" ? 503 : 200).json({ outcome });
    } catch (error) {
      next(error); // Kora down or our database down: 500 makes Kora retry
    }
  });

  return router;
}
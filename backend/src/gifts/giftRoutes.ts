import { Router } from "express";
import type { Response } from "express";
import { getUserId, requireAuth } from "../auth/authMiddleware.js";
import type { TokenOptions } from "../auth/token.js";
import type { Db } from "../db/client.js";
import { KoraApiError } from "../kora/koraClient.js";
import type { KoraClient } from "../kora/koraClient.js";
import { handleKoraWebhook } from "../webhooks/koraWebhook.js";
import { startGiftCheckout } from "./giftCheckout.js";
import { GiftError } from "./giftService.js";

export interface GiftRouterDeps {
  db: Db;
  kora: KoraClient;
  jwt: TokenOptions;
  redirectUrl: string; // where Kora sends the sender after paying
  notificationUrl: string; // where Kora sends the webhook
}

// What the frontend is allowed to see about a gift
const publicGiftSelect = {
  id: true,
  tokens: true,
  amountKobo: true,
  status: true,
  paymentCurrency: true,
  recipient: { select: { platform: true, username: true } },
} as const;

function unauthorized(res: Response) {
  res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Please log in to continue" } });
}

export function createGiftRouter({ db, kora, jwt, redirectUrl, notificationUrl }: GiftRouterDeps): Router {
  const router = Router();

  router.use(requireAuth(jwt.secret));

  router.post("/", async (req, res, next) => {
    try {
      const sender = await db.user.findUnique({ where: { id: getUserId(res) }, select: { id: true, email: true } });
      if (!sender) {
        unauthorized(res);
        return;
      }

      const { gift, checkoutUrl } = await startGiftCheckout(db, kora, sender, req.body, { redirectUrl, notificationUrl });

      res.status(201).json({
        gift: {
          id: gift.id,
          tokens: gift.tokens,
          amountKobo: gift.amountKobo,
          status: gift.status,
          paymentCurrency: gift.paymentCurrency,
          recipient: gift.recipient,
        },
        checkoutUrl,
      });
    } catch (error) {
      if (error instanceof GiftError) {
        res.status(400).json({
          error: { code: error.code, message: "Please check the details you entered", issues: error.issues },
        });
        return;
      }

      if (error instanceof KoraApiError) {
        // The provider's own message stays in our log, not in the response
        console.error("[gifts] could not start checkout:", error.message);
        res.status(502).json({
          error: { code: "PAYMENT_PROVIDER_ERROR", message: "We couldn't start the payment. Please try again." },
        });
        return;
      }

      next(error);
    }
  });

  // The sender checks whether their gift was paid. Only the sender can see it.
  router.get("/:reference", async (req, res, next) => {
    try {
      const reference = String(req.params.reference);
      const where = { koraReference: reference, senderId: getUserId(res) };

      let gift = await db.gift.findFirst({ where, select: publicGiftSelect });
      if (!gift) {
        res.status(404).json({ error: { code: "NOT_FOUND", message: "Gift not found" } });
        return;
      }

      if (gift.status === "PENDING") {
        // The webhook may be late or unable to reach us. Ask Kora directly, using the same
        // checks as the webhook, so a paid gift is never stuck.
        try {
          await handleKoraWebhook(db, kora, { event: "charge.success", data: { reference } });
          gift = (await db.gift.findFirst({ where, select: publicGiftSelect })) ?? gift;
        } catch {
          // Kora unreachable or the charge doesn't exist yet: the gift simply stays pending
        }
      }

      res.json({ gift });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
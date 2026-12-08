import { Router } from "express";
import type { Response } from "express";
import { getOptionalUserId, getUserId, optionalAuth, requireAuth } from "../auth/authMiddleware.js";
import type { TokenOptions } from "../auth/token.js";
import type { Db } from "../db/client.js";
import { KoraApiError } from "../kora/koraClient.js";
import type { KoraClient } from "../kora/koraClient.js";
import { handleKoraWebhook } from "../webhooks/koraWebhook.js";
import { startGiftCheckout } from "./giftCheckout.js";
import { GiftError } from "./giftService.js";
import type { Sender } from "./giftService.js";
import { guestEmailSchema } from "./schemas.js";

export interface GiftRouterDeps {
  db: Db;
  kora: KoraClient;
  jwt: TokenOptions;
  redirectUrl: string; // where Kora sends the sender after paying
  notificationUrl: string; // where Kora sends the webhook
}

// What anyone holding the gift reference may see. Never the sender's email.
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

  // Anyone can send a gift. Logged in, the email comes from the account; as a guest, from the request.
  router.post("/", optionalAuth(jwt.secret), async (req, res, next) => {
    try {
      const userId = getOptionalUserId(res);
      let sender: Sender;

      if (userId) {
        const user = await db.user.findUnique({ where: { id: userId }, select: { id: true, email: true } });
        if (!user) {
          unauthorized(res);
          return;
        }
        sender = { id: user.id, email: user.email };
      } else {
        const guestEmail = guestEmailSchema.safeParse((req.body as { senderEmail?: unknown } | undefined)?.senderEmail);
        if (!guestEmail.success) {
          res.status(400).json({
            error: {
              code: "INVALID_INPUT",
              message: "Please check the details you entered",
              issues: ["Enter a valid email address so we can send your receipt"],
            },
          });
          return;
        }
        sender = { id: null, email: guestEmail.data };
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

    // Gifts the logged-in person sent
  router.get("/sent", requireAuth(jwt.secret), async (_req, res, next) => {
    try {
      const gifts = await db.gift.findMany({
        where: { senderId: getUserId(res) },
        orderBy: { createdAt: "desc" },
        take: 50,
        select: {
          id: true,
          tokens: true,
          amountKobo: true,
          status: true,
          paymentCurrency: true,
          message: true,
          createdAt: true,
          recipient: { select: { platform: true, username: true } },
        },
      });
      res.json({ gifts });
    } catch (error) {
      next(error);
    }
  });

  // Paid gifts sent to handles this person has claimed. An anonymous sender's name is never shown.
  router.get("/received", requireAuth(jwt.secret), async (_req, res, next) => {
    try {
      const rows = await db.gift.findMany({
        where: { status: "FUNDED", recipient: { userId: getUserId(res) } },
        orderBy: { fundedAt: "desc" },
        take: 50,
        select: {
          id: true,
          tokens: true,
          amountKobo: true,
          message: true,
          anonymous: true,
          senderName: true,
          fundedAt: true,
          recipient: { select: { platform: true, username: true } },
        },
      });

      const gifts = rows.map(({ anonymous, senderName, ...gift }) => ({
        ...gift,
        from: anonymous ? null : senderName,
      }));
      res.json({ gifts });
    } catch (error) {
      next(error);
    }
  });

  // Checking whether a gift was paid. The reference is random and only the payer learns it (from
  // Kora's redirect), so it works as a private link and needs no login: guests can use it too.
  router.get("/:reference", async (req, res, next) => {
    try {
      const reference = String(req.params.reference);
      const where = { koraReference: reference };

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
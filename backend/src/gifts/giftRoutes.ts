import { Router } from "express";
import type { Response } from "express";
import { getOptionalUserId, getUserId, optionalAuth, requireAuth } from "../auth/authMiddleware.js";
import type { TokenOptions } from "../auth/token.js";
import type { Db } from "../db/client.js";
import { PaymentProviderError } from "../payments/errors.js";
import type { KoraClient } from "../kora/koraClient.js";
import { confirmBatchCharge, confirmGiftCharge } from "../payments/chargeConfirmation.js";
import type { Collections } from "../payments/collections.js";
import { koraCollections } from "../payments/koraCollections.js";
import { startGiftCheckout } from "./giftCheckout.js";
import { GiftError } from "./giftService.js";
import type { Sender } from "./giftService.js";
import { guestEmailSchema } from "./schemas.js";
import { startBulkCheckout } from "./bulkCheckout.js";

export interface GiftRouterDeps {
  db: Db;
  kora: KoraClient;
  collections?: Collections; // who takes the sender's money; Kora unless told otherwise
  jwt: TokenOptions;
  redirectUrl: string;
  bulkRedirectUrl: string;
  notificationUrl: string;
  onGiftFunded?: (giftId: string) => void | Promise<void>;
  onBatchFunded?: (batchId: string) => void | Promise<void>;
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

const publicBatchSelect = {
  id: true,
  totalKobo: true,
  status: true,
  paymentCurrency: true,
  gifts: {
    orderBy: { createdAt: "asc" },
    select: { tokens: true, amountKobo: true, recipient: { select: { platform: true, username: true } } },
  },
} as const;

function unauthorized(res: Response) {
  res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Please log in to continue" } });
}

export function createGiftRouter({
  db,
  kora,
  collections = koraCollections(kora),
  jwt,
  redirectUrl,
  bulkRedirectUrl,
  notificationUrl,
  onGiftFunded,
  onBatchFunded,
}: GiftRouterDeps): Router {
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

      const { gift, checkoutUrl } = await startGiftCheckout(db, collections, sender, req.body, { redirectUrl, notificationUrl });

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
      if (error instanceof GiftError && error.code === "LIMIT_EXCEEDED") {
        // The message already says what the limit is and how to raise it
        res.status(403).json({ error: { code: error.code, message: error.issues[0] ?? "This is above your sending limit" } });
        return;
      }

      if (error instanceof GiftError) {
        res.status(400).json({
          error: { code: error.code, message: "Please check the details you entered", issues: error.issues },
        });
        return;
      }

      if (error instanceof PaymentProviderError) {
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

    // One payment for gifts to several handles. Needs an account, so every gift has a known sender.
  router.post("/bulk", requireAuth(jwt.secret), async (req, res, next) => {
    try {
      const user = await db.user.findUnique({ where: { id: getUserId(res) }, select: { id: true, email: true } });
      if (!user) {
        unauthorized(res);
        return;
      }

      const { batch, checkoutUrl } = await startBulkCheckout(db, collections, user, req.body, {
        redirectUrl: bulkRedirectUrl,
        notificationUrl,
      });

      res.status(201).json({
        batch: { id: batch.id, totalKobo: batch.totalKobo, status: batch.status, paymentCurrency: batch.paymentCurrency, gifts: batch.gifts },
        checkoutUrl,
      });
    } catch (error) {
      if (error instanceof GiftError && error.code === "LIMIT_EXCEEDED") {
        // The message already says what the limit is and how to raise it
        res.status(403).json({ error: { code: error.code, message: error.issues[0] ?? "This is above your sending limit" } });
        return;
      }

      if (error instanceof GiftError) {
        res.status(400).json({
          error: { code: error.code, message: "Please check the details you entered", issues: error.issues },
        });
        return;
      }

      if (error instanceof PaymentProviderError) {
        console.error("[gifts] could not start bulk checkout:", error.message);
        res.status(502).json({
          error: { code: "PAYMENT_PROVIDER_ERROR", message: "We couldn't start the payment. Please try again." },
        });
        return;
      }

      next(error);
    }
  });

  // Checking whether a bulk payment went through, the same way a single gift is checked
  router.get("/bulk/:reference", async (req, res, next) => {
    try {
      const reference = String(req.params.reference);
      const where = { koraReference: reference };

      let batch = await db.giftBatch.findFirst({ where, select: publicBatchSelect });
      if (!batch) {
        res.status(404).json({ error: { code: "NOT_FOUND", message: "Payment not found" } });
        return;
      }

      if (batch.status === "PENDING") {
        try {
          await confirmBatchCharge(db, collections, reference, onBatchFunded);
          batch = (await db.giftBatch.findFirst({ where, select: publicBatchSelect })) ?? batch;
        } catch (error) {
          // The provider can't confirm yet: the page asks again in a few seconds. Log it, so a stuck payment is not silent.
          console.error(`[${collections.name}] could not confirm batch ${reference}:`, error instanceof Error ? error.message : "unknown error");
        }
      }

      res.json({ batch });
    } catch (error) {
      next(error);
    }
  });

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
     
        try {
                   await confirmGiftCharge(db, collections, reference, onGiftFunded);
          gift = (await db.gift.findFirst({ where, select: publicGiftSelect })) ?? gift;
        } catch (error) {
          console.error(`[${collections.name}] could not confirm gift ${reference}:`, error instanceof Error ? error.message : "unknown error");
        }
      }

      res.json({ gift });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
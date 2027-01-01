import cors from "cors";
import express from "express";
import type { ErrorRequestHandler, RequestHandler } from "express";
import { requireAuth } from "./auth/authMiddleware.js";
import { createAuthRouter } from "./auth/authRoutes.js";
import type { TokenOptions } from "./auth/token.js";
import { createBankRouter } from "./banks/bankRoutes.js";
import type { ClaimProviders } from "./claims/claimService.js";
import type { Db } from "./db/client.js";
import { createGiftRouter } from "./gifts/giftRoutes.js";
import { limitByIp, limitByUser } from "./http/rateLimit.js";
import type { RateLimitConfig } from "./http/rateLimit.js";
import { createIdentityRouter } from "./identities/identityRoutes.js";
import type { KoraClient } from "./kora/koraClient.js";
import { createKycRouter } from "./kyc/kycRoutes.js";
import { createKoraWebhookRouter } from "./webhooks/koraWebhookRoute.js";
import { createWithdrawalRouter } from "./withdrawals/withdrawalRoutes.js";
import { createGiftNotifier } from "./email/giftEmails.js";
import type { Mailer } from "./email/mailer.js";
import type { Collections } from "./payments/collections.js";
import type { Payouts } from "./payments/payouts.js";
import { createFlutterwaveWebhookRouter } from "./webhooks/flutterwaveWebhookRoute.js";
import { createAdminRouter } from "./admin/adminRoutes.js";
import { createCampaignRouter } from "./campaigns/campaignRoutes.js";
import { createPinRouter } from "./pin/pinRoutes.js";
import { createBatchNotifier } from "./email/batchEmails.js"

export interface AppOptions {
  frontendUrl?: string;
  backendUrl?: string; // the public address of this server, used for Kora's webhook
  db?: Db;
  jwt?: TokenOptions;
  bcryptCost?: number;
  kora?: KoraClient; // already holds the secret and public keys it needs
  koraSecretKey?: string; // used only to verify webhook signatures
  payouts?: Payouts; // who sends money out (withdrawals, bank list); Kora when left out
  collections?: Collections; // who takes the sender's money; Kora when left out
  flutterwaveSecretHash?: string; // checks that a webhook really comes from Flutterwave
  telegramBotToken?: string;
  claimProviders?: ClaimProviders; // X and TikTok logins, for claiming a handle
  rateLimits?: RateLimitConfig; // leave out to switch limiting off (tests)
  trustProxy?: number;
  mailer?: Mailer;
  requirePin?: boolean;
  identityHashSecret?: string; // key for the BVN/NIN fingerprints
}

export function createApp(options: AppOptions = {}) {
  const { db, jwt, kora, koraSecretKey, collections, payouts, flutterwaveSecretHash, frontendUrl, backendUrl, telegramBotToken, claimProviders, rateLimits, trustProxy,requirePin, mailer, identityHashSecret } =
    options;

      const onGiftFunded = db && mailer && frontendUrl ? createGiftNotifier({ db, mailer, frontendUrl }) : undefined;

            const onBatchFunded = db && mailer && frontendUrl ? createBatchNotifier({ db, mailer, frontendUrl }) : undefined;
  const app = express();

  app.disable("x-powered-by");
  if (trustProxy !== undefined) app.set("trust proxy", trustProxy);
  app.use(cors({ origin: frontendUrl }));
  // A selfie is a photo: this one route may carry a larger body than the usual 100 KB
  app.use("/kyc/nin", express.json({ limit: "3mb" }));
  app.use(express.json());

  if (rateLimits) {
    // Kora's webhooks and the health check are never limited: blocking Kora's retries could delay a payment
    const everything = limitByIp(rateLimits.api);
    const unlessExempt: RequestHandler = (req, res, next) =>
      req.path === "/health" || req.path.startsWith("/webhooks") ? next() : everything(req, res, next);
    app.use(unlessExempt);

    if (db && jwt) {
      app.post("/auth/login", limitByIp(rateLimits.login));
      app.post("/auth/register", limitByIp(rateLimits.register));

      app.post("/pin", requireAuth(jwt.secret), limitByUser(rateLimits.withdrawal));
      app.post("/gifts", limitByIp(rateLimits.gift));
      app.post("/gifts/bulk", limitByIp(rateLimits.gift));
      app.post("/identities/claim/start", limitByIp(rateLimits.claim));

      if (kora) {
        // Login runs first, so strangers cannot use up a real person's allowance
        app.post("/kyc/bvn", requireAuth(jwt.secret), limitByUser(rateLimits.bvn));
        app.post("/kyc/nin", requireAuth(jwt.secret), limitByUser(rateLimits.bvn));
        app.post("/withdrawals", requireAuth(jwt.secret), limitByUser(rateLimits.withdrawal));
      }
    }
  }

  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  if (db && jwt) {
    app.use("/auth", createAuthRouter({ db, jwt, bcryptCost: options.bcryptCost }));
    app.use("/identities", createIdentityRouter({ db, jwt, telegramBotToken, frontendUrl, claimProviders }));
    app.use("/campaigns", createCampaignRouter({ db, jwt }));
    app.use("/admin", createAdminRouter({ db, jwt }));
    app.use("/pin", createPinRouter({ db, jwt, bcryptCost: options.bcryptCost }));
  }

  if (db && collections && flutterwaveSecretHash) {
    app.use("/webhooks", createFlutterwaveWebhookRouter({ db, collections, payouts, secretHash: flutterwaveSecretHash, onGiftFunded, onBatchFunded }));
  }

  if (db && kora && koraSecretKey) {
   app.use("/webhooks", createKoraWebhookRouter({ db, kora, secretKey: koraSecretKey, onGiftFunded, onBatchFunded }));
  }

  if (db && jwt && kora) {
    app.use("/kyc", createKycRouter({ db, kora, jwt, identityHashSecret }));
  }

  if (jwt && kora) {
    app.use("/banks", createBankRouter({ jwt, kora: payouts ?? kora }));
  }

  if (db && jwt && kora && frontendUrl && backendUrl) {
    app.use(
      "/gifts",
      createGiftRouter({
        db,
        kora,
        collections,
        jwt,
        redirectUrl: `${frontendUrl}/gift/complete`,
        bulkRedirectUrl: `${frontendUrl}/gift/bulk-complete`,
        notificationUrl: `${backendUrl}/webhooks/kora`,
        onGiftFunded,
        onBatchFunded
      })
    );
  }

  if (db && jwt && kora && backendUrl) {
    app.use("/withdrawals", createWithdrawalRouter({ db, kora: payouts ?? kora, jwt, notificationUrl: `${backendUrl}/webhooks/kora`, requirePin }));
  }

  app.use((_req, res) => {
    res.status(404).json({ error: { code: "NOT_FOUND", message: "Route not found" } });
  });

  const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
    if ((error as { type?: string } | null)?.type === "entity.parse.failed") {
      res.status(400).json({ error: { code: "INVALID_JSON", message: "Request body is not valid JSON" } });
      return;
    }

    // Details go to the server log only, never to the caller
    console.error(error);
    res.status(500).json({ error: { code: "INTERNAL_ERROR", message: "Something went wrong" } });
  };
  app.use(errorHandler);

  return app;
}
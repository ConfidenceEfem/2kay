import cors from "cors";
import express from "express";
import type { ErrorRequestHandler } from "express";
import { createAuthRouter } from "./auth/authRoutes.js";
import type { TokenOptions } from "./auth/token.js";
import type { Db } from "./db/client.js";
import { createGiftRouter } from "./gifts/giftRoutes.js";
import { createIdentityRouter } from "./identities/identityRoutes.js";
import type { KoraClient } from "./kora/koraClient.js";
import { createKoraWebhookRouter } from "./webhooks/koraWebhookRoute.js";

export interface AppOptions {
  frontendUrl?: string;
  backendUrl?: string; // the public address of this server, used for Kora's webhook
  db?: Db;
  jwt?: TokenOptions;
  bcryptCost?: number;
  kora?: KoraClient;
  koraSecretKey?: string;
  telegramBotToken?: string;
}

export function createApp(options: AppOptions = {}) {
  const { db, jwt, kora, koraSecretKey, frontendUrl, backendUrl, telegramBotToken } = options;
  const app = express();

  app.disable("x-powered-by");
  app.use(cors({ origin: frontendUrl }));
  app.use(express.json());

  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  if (db && jwt) {
    app.use("/auth", createAuthRouter({ db, jwt, bcryptCost: options.bcryptCost }));
    app.use("/identities", createIdentityRouter({ db, jwt, telegramBotToken }));
  }

  if (db && kora && koraSecretKey) {
    app.use("/webhooks", createKoraWebhookRouter({ db, kora, secretKey: koraSecretKey }));
  }

  if (db && jwt && kora && frontendUrl && backendUrl) {
    app.use(
      "/gifts",
      createGiftRouter({
        db,
        kora,
        jwt,
        redirectUrl: `${frontendUrl}/gift/complete`,
        notificationUrl: `${backendUrl}/webhooks/kora`,
      })
    );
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
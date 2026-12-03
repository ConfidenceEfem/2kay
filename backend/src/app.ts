import cors from "cors";
import express from "express";
import type { ErrorRequestHandler } from "express";
import { createAuthRouter } from "./auth/authRoutes.js";
import type { TokenOptions } from "./auth/token.js";
import type { Db } from "./db/client.js";
import type { KoraClient } from "./kora/koraClient.js";
import { createKoraWebhookRouter } from "./webhooks/koraWebhookRoute.js";

export interface AppOptions {
  frontendUrl?: string;
  db?: Db;
  jwt?: TokenOptions;
  bcryptCost?: number;
  kora?: KoraClient;
  koraSecretKey?: string;
}

export function createApp(options: AppOptions = {}) {
  const app = express();

  app.disable("x-powered-by");
  app.use(cors({ origin: options.frontendUrl }));
  app.use(express.json());

  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  if (options.db && options.jwt) {
    app.use("/auth", createAuthRouter({ db: options.db, jwt: options.jwt, bcryptCost: options.bcryptCost }));
  }

  if (options.db && options.kora && options.koraSecretKey) {
    app.use(
      "/webhooks",
      createKoraWebhookRouter({ db: options.db, kora: options.kora, secretKey: options.koraSecretKey })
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
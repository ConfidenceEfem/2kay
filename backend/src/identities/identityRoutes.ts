import { Router } from "express";
import { getUserId, requireAuth } from "../auth/authMiddleware.js";
import type { TokenOptions } from "../auth/token.js";
import type { Db } from "../db/client.js";
import { verifyTelegramLogin } from "../telegram/telegramAuth.js";
import { IdentityError, claimTelegramIdentity, listIdentities } from "./identityService.js";

export interface IdentityRouterDeps {
  db: Db;
  jwt: TokenOptions;
  telegramBotToken?: string;
}

export function createIdentityRouter({ db, jwt, telegramBotToken }: IdentityRouterDeps): Router {
  const router = Router();

  router.use(requireAuth(jwt.secret));

  router.get("/", async (_req, res, next) => {
    try {
      res.json(await listIdentities(db, getUserId(res)));
    } catch (error) {
      next(error);
    }
  });

  router.post("/claim/telegram", async (req, res, next) => {
    if (!telegramBotToken) {
      res.status(503).json({ error: { code: "NOT_CONFIGURED", message: "Telegram claiming is not available yet" } });
      return;
    }

    const verification = verifyTelegramLogin(req.body, telegramBotToken);
    if (!verification.ok) {
      // One message for every failure, so callers learn nothing about how to forge a payload
      res.status(400).json({
        error: { code: "INVALID_TELEGRAM_LOGIN", message: "We couldn't verify your Telegram login. Please try again." },
      });
      return;
    }

    try {
      const identity = await claimTelegramIdentity(db, getUserId(res), verification.user);
      res.json({ identity });
    } catch (error) {
      if (error instanceof IdentityError) {
        res.status(409).json({
          error: { code: error.code, message: "This Telegram account is already linked to another 2kay account" },
        });
        return;
      }
      next(error);
    }
  });

  return router;
}
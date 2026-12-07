import { Router } from "express";
import { getUserId, requireAuth } from "../auth/authMiddleware.js";
import type { TokenOptions } from "../auth/token.js";
import { ClaimStartError, finishClaim, startClaim } from "../claims/claimService.js";
import type { ClaimProviders } from "../claims/claimService.js";
import type { ClaimPlatform } from "../claims/provider.js";
import type { Db } from "../db/client.js";
import { verifyTelegramLogin } from "../telegram/telegramAuth.js";
import { IdentityError, claimTelegramIdentity, listIdentities } from "./identityService.js";

export interface IdentityRouterDeps {
  db: Db;
  jwt: TokenOptions;
  telegramBotToken?: string;
  frontendUrl?: string; // where the browser is sent after a platform login
  claimProviders?: ClaimProviders;
}

const PLATFORM_FROM_PATH: Record<string, ClaimPlatform> = { x: "X", tiktok: "TIKTOK", telegram: "TELEGRAM" };

export function createIdentityRouter({
  db,
  jwt,
  telegramBotToken,
  frontendUrl,
  claimProviders = {},
}: IdentityRouterDeps): Router {
  const router = Router();

  // The platform sends the person's browser here, so there is no login header to check.
  // What proves who they are is the one-time state we issued when the claim started.
  router.get("/claim/callback/:platform", async (req, res, next) => {
    if (!frontendUrl) {
      res.status(503).json({ error: { code: "NOT_CONFIGURED", message: "Claiming is not available yet" } });
      return;
    }

    const sendBack = (path: "/claim/success" | "/claim/error", params: Record<string, string>) =>
      res.redirect(`${frontendUrl}${path}?${new URLSearchParams(params).toString()}`);

    try {
      const platform = PLATFORM_FROM_PATH[String(req.params.platform)];
      if (!platform) {
        sendBack("/claim/error", { reason: "UNSUPPORTED_PLATFORM" });
        return;
      }

      const { code, state, error } = req.query;

      if (typeof error === "string") {
        // The person pressed "cancel" on the platform
        sendBack("/claim/error", { reason: "ACCESS_DENIED" });
        return;
      }

      if (typeof code !== "string" || !code || typeof state !== "string" || !state) {
        sendBack("/claim/error", { reason: "MISSING_PARAMS" });
        return;
      }

      const result = await finishClaim(db, claimProviders, { platform, code, state });

      if (result.ok) sendBack("/claim/success", { platform: result.platform, username: result.username });
      else sendBack("/claim/error", { reason: result.reason });
    } catch (error) {
      next(error);
    }
  });

  router.use(requireAuth(jwt.secret));

  router.get("/", async (_req, res, next) => {
    try {
      res.json(await listIdentities(db, getUserId(res)));
    } catch (error) {
      next(error);
    }
  });

  router.post("/claim/start", async (req, res, next) => {
    try {
      res.json(await startClaim(db, claimProviders, getUserId(res), req.body));
    } catch (error) {
      if (error instanceof ClaimStartError) {
        const failures = {
          INVALID_INPUT: { status: 400, message: "Please check the handle you entered" },
          PLATFORM_NOT_AVAILABLE: { status: 503, message: "Claiming on that platform is not available yet" },
          IDENTITY_TAKEN: { status: 409, message: "That handle is already linked to another 2kay account" },
        } as const;
        const { status, message } = failures[error.code];

        res.status(status).json({ error: { code: error.code, message, issues: error.issues } });
        return;
      }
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
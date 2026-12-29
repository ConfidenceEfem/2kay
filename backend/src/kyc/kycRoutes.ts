import { sentInWindow } from "../limits/sendLimits.js";
import { WITHDRAW_DAY_MS, WITHDRAW_WINDOW_MS, withdrawnSince } from "../limits/withdrawalLimits.js";
import { Router } from "express";
import { getUserId, requireAuth } from "../auth/authMiddleware.js";
import type { TokenOptions } from "../auth/token.js";
import type { Db } from "../db/client.js";
import { sendError, unauthorized } from "../http/errors.js";
import { KoraApiError } from "../kora/koraClient.js";
import type { KoraClient } from "../kora/koraClient.js";
import { limitsFor, tierOf } from "../limits/limits.js";
import { KycError, verifyUserKyc, verifyUserNin } from "./kycService.js";

export interface KycRouterDeps {
  db: Db;
  kora: KoraClient;
  jwt: TokenOptions;
  identityHashSecret?: string; // key for the BVN/NIN fingerprints; without it NIN verification is off
}

export function createKycRouter({ db, kora, jwt, identityHashSecret }: KycRouterDeps): Router {
  const router = Router();

  router.use(requireAuth(jwt.secret));

  router.get("/", async (_req, res, next) => {
    try {
      const user = await db.user.findUnique({
        where: { id: getUserId(res) },
        select: { kycVerifiedAt: true, kycFullName: true, ninVerifiedAt: true, manualReviewAt: true },
      });
      if (!user) {
        unauthorized(res);
        return;
      }

      const tier = tierOf(user);
      // What the next step up would unlock. Past NIN the only step is a review by us, which isn't self-service.
      const next = tier === "NONE" ? "BVN" : tier === "BVN" ? "NIN" : null;
      const userId = getUserId(res);
      const usage = {
        withdrawnTodayKobo: await withdrawnSince(db, userId, WITHDRAW_DAY_MS),
        withdrawn30dKobo: await withdrawnSince(db, userId, WITHDRAW_WINDOW_MS),
        sent30dKobo: await sentInWindow(db, { id: userId, email: (await db.user.findUnique({ where: { id: userId }, select: { email: true } }))?.email ?? "" }),
      };
      const levels = { tier, limits: limitsFor(tier), nextLimits: next ? limitsFor(next) : null, usage };
      res.json(
        user.kycVerifiedAt && user.kycFullName
          ? { verified: true, fullName: user.kycFullName, ninVerified: Boolean(user.ninVerifiedAt), ...levels }
          : { verified: false, ninVerified: false, ...levels }
      );
    } catch (error) {
      next(error);
    }
  });

  const KYC_FAILURES = {
    BVN_REQUIRED: { status: 403, message: "Verify your BVN first" },
    IDENTITY_IN_USE: { status: 409, message: "This identity is already linked to another 2kay account" },
    NOT_AVAILABLE: { status: 503, message: "This check isn't available right now" },
  } as const;

  router.post("/nin", async (req, res, next) => {
    try {
      res.json(await verifyUserNin(db, kora, getUserId(res), req.body, identityHashSecret));
    } catch (error) {
      if (error instanceof KycError) {
        if (error.code === "USER_NOT_FOUND") {
          unauthorized(res);
        } else if (error.code === "INVALID_INPUT") {
          sendError(res, 400, error.code, "Please check the details you entered", error.issues);
        } else {
          const failure = KYC_FAILURES[error.code];
          sendError(res, failure.status, error.code, failure.message);
        }
        return;
      }

      if (error instanceof KoraApiError) {
        // Kora couldn't find or match the person: a normal "not verified" outcome, not a server problem
        if ([400, 404, 422].includes(error.status)) {
          res.json({ verified: false, reason: "DETAILS_MISMATCH" });
          return;
        }
        // The status only: nothing from the request, which holds the NIN and the selfie
        console.error(`[kyc] NIN verification unavailable (Kora status ${error.status})`);
        sendError(res, 502, "VERIFICATION_UNAVAILABLE", "We couldn't verify your details right now. Please try again later.");
        return;
      }

      next(error);
    }
  });

  router.post("/bvn", async (req, res, next) => {
    try {
      res.json(await verifyUserKyc(db, kora, getUserId(res), req.body, identityHashSecret));
    } catch (error) {
      if (error instanceof KycError) {
        if (error.code === "USER_NOT_FOUND") {
          unauthorized(res);
        } else if (error.code === "INVALID_INPUT") {
          sendError(res, 400, error.code, "Please check the details you entered", error.issues);
        } else {
          const failure = KYC_FAILURES[error.code];
          sendError(res, failure.status, error.code, failure.message);
        }
        return;
      }

      if (error instanceof KoraApiError) {
        // Kora couldn't find or match the person: a normal "not verified" outcome, not a server problem
        if ([400, 404, 422].includes(error.status)) {
          res.json({ verified: false });
          return;
        }

        // Log the status only: nothing from the request, which holds the BVN
        console.error(`[kyc] verification unavailable (Kora status ${error.status})`);
        sendError(res, 502, "VERIFICATION_UNAVAILABLE", "We couldn't verify your details right now. Please try again later.");
        return;
      }

      next(error);
    }
  });

  return router;
}
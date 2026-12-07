import { Router } from "express";
import { getUserId, requireAuth } from "../auth/authMiddleware.js";
import type { TokenOptions } from "../auth/token.js";
import type { Db } from "../db/client.js";
import { sendError, unauthorized } from "../http/errors.js";
import { KoraApiError } from "../kora/koraClient.js";
import type { KoraClient } from "../kora/koraClient.js";
import { KycError, verifyUserKyc } from "./kycService.js";

export interface KycRouterDeps {
  db: Db;
  kora: KoraClient;
  jwt: TokenOptions;
}

export function createKycRouter({ db, kora, jwt }: KycRouterDeps): Router {
  const router = Router();

  router.use(requireAuth(jwt.secret));

  router.get("/", async (_req, res, next) => {
    try {
      const user = await db.user.findUnique({
        where: { id: getUserId(res) },
        select: { kycVerifiedAt: true, kycFullName: true },
      });
      if (!user) {
        unauthorized(res);
        return;
      }

      res.json(user.kycVerifiedAt && user.kycFullName ? { verified: true, fullName: user.kycFullName } : { verified: false });
    } catch (error) {
      next(error);
    }
  });

  router.post("/bvn", async (req, res, next) => {
    try {
      res.json(await verifyUserKyc(db, kora, getUserId(res), req.body));
    } catch (error) {
      if (error instanceof KycError) {
        if (error.code === "USER_NOT_FOUND") {
          unauthorized(res);
        } else {
          sendError(res, 400, error.code, "Please check the details you entered", error.issues);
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
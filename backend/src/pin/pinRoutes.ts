import { Router } from "express";
import { getUserId, requireAuth } from "../auth/authMiddleware.js";
import type { TokenOptions } from "../auth/token.js";
import type { Db } from "../db/client.js";
import { sendError } from "../http/errors.js";
import { PinError, hasPin, setPin } from "./pinService.js";

export interface PinRouterDeps {
  db: Db;
  jwt: TokenOptions;
  bcryptCost?: number;
}

// These are 403, not 401: the person is logged in, and a 401 would sign them out
export const PIN_ERRORS: Record<string, { status: number; message: string }> = {
  INVALID_INPUT: { status: 400, message: "Please check the details you entered" },
  INVALID_PASSWORD: { status: 403, message: "That password is not correct" },
  PIN_REQUIRED: { status: 403, message: "Set a withdrawal PIN before you withdraw" },
  PIN_INVALID: { status: 403, message: "That PIN is not correct" },
  PIN_LOCKED: { status: 429, message: "Too many wrong PINs. Try again in 15 minutes." },
};

export function createPinRouter({ db, jwt, bcryptCost }: PinRouterDeps): Router {
  const router = Router();
  router.use(requireAuth(jwt.secret));

  router.get("/", async (_req, res, next) => {
    try {
      res.json({ hasPin: await hasPin(db, getUserId(res)) });
    } catch (error) {
      next(error);
    }
  });

  router.post("/", async (req, res, next) => {
    try {
      await setPin(db, getUserId(res), req.body, { bcryptCost });
      res.json({ hasPin: true });
    } catch (error) {
      if (error instanceof PinError) {
        const { status, message } = PIN_ERRORS[error.code]!;
        sendError(res, status, error.code, message, error.issues);
        return;
      }
      next(error);
    }
  });

  return router;
}
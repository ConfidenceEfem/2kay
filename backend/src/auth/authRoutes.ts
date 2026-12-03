import { Router } from "express";
import type { NextFunction, Response } from "express";
import type { Db } from "../db/client.js";
import { AuthError, loginUser, registerUser } from "./authService.js";
import type { AuthErrorCode } from "./authService.js";
import { getUserId, requireAuth } from "./authMiddleware.js";
import { signToken } from "./token.js";
import type { TokenOptions } from "./token.js";

export interface AuthRouterDeps {
  db: Db;
  jwt: TokenOptions;
  bcryptCost?: number;
}

const ERRORS: Record<AuthErrorCode, { status: number; message: string }> = {
  INVALID_INPUT: { status: 400, message: "Please check the details you entered" },
  EMAIL_TAKEN: { status: 409, message: "An account with this email already exists" },
  INVALID_CREDENTIALS: { status: 401, message: "Incorrect email or password" },
};

// Known auth problems get a clear response. Anything else goes to the global handler.
function sendAuthError(error: unknown, res: Response, next: NextFunction) {
  if (!(error instanceof AuthError)) {
    next(error);
    return;
  }

  const { status, message } = ERRORS[error.code];
  res.status(status).json({
    error: {
      code: error.code,
      message,
      ...(error.issues.length > 0 && { issues: error.issues }),
    },
  });
}

export function createAuthRouter({ db, jwt, bcryptCost }: AuthRouterDeps): Router {
  const router = Router();

  router.post("/register", async (req, res, next) => {
    try {
      const user = await registerUser(db, req.body, { bcryptCost });
      res.status(201).json({ token: signToken(user.id, jwt), user });
    } catch (error) {
      sendAuthError(error, res, next);
    }
  });

  router.post("/login", async (req, res, next) => {
    try {
      const user = await loginUser(db, req.body, { bcryptCost });
      res.json({ token: signToken(user.id, jwt), user });
    } catch (error) {
      sendAuthError(error, res, next);
    }
  });

  router.get("/me", requireAuth(jwt.secret), async (_req, res, next) => {
    try {
      const user = await db.user.findUnique({
        where: { id: getUserId(res) },
        select: { id: true, email: true, kycVerifiedAt: true },
      });

      // A valid token for a user that no longer exists must not work
      if (!user) {
        res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Please log in to continue" } });
        return;
      }

      res.json({ user: { id: user.id, email: user.email, kycVerified: user.kycVerifiedAt !== null } });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
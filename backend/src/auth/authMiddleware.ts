import type { Request, RequestHandler, Response } from "express";
import { verifyToken } from "./token.js";

function unauthorized(res: Response) {
  res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Please log in to continue" } });
}

// Reads "Authorization: Bearer <token>" and returns the user id, or null if it is missing or invalid
function userIdFrom(req: Request, secret: string): string | null {
  const parts = (req.header("authorization") ?? "").split(" ");
  const [scheme, token] = parts;

  const verified = parts.length === 2 && scheme?.toLowerCase() === "bearer" && token ? verifyToken(token, secret) : null;
  return verified ? verified.userId : null;
}

export function requireAuth(secret: string): RequestHandler {
  return (req, res, next) => {
    const userId = userIdFrom(req, secret);

    if (!userId) {
      unauthorized(res);
      return;
    }

    res.locals.userId = userId;
    next();
  };
}

// For routes that work with or without a login. No Authorization header means a guest.
// A header that is present but invalid is refused, so an expired session is never treated as a guest.
export function optionalAuth(secret: string): RequestHandler {
  return (req, res, next) => {
    if (req.header("authorization") === undefined) {
      next();
      return;
    }

    const userId = userIdFrom(req, secret);

    if (!userId) {
      unauthorized(res);
      return;
    }

    res.locals.userId = userId;
    next();
  };
}

// Use inside any route that sits behind requireAuth
export function getUserId(res: Response): string {
  return res.locals.userId as string;
}

// Use inside a route that sits behind optionalAuth: undefined means a guest
export function getOptionalUserId(res: Response): string | undefined {
  return res.locals.userId as string | undefined;
}
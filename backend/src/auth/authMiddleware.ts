import type { RequestHandler, Response } from "express";
import { verifyToken } from "./token.js";

export function requireAuth(secret: string): RequestHandler {
  return (req, res, next) => {
    const parts = (req.header("authorization") ?? "").split(" ");
    const [scheme, token] = parts;

    const verified = parts.length === 2 && scheme?.toLowerCase() === "bearer" && token ? verifyToken(token, secret) : null;

    if (!verified) {
      res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Please log in to continue" } });
      return;
    }

    res.locals.userId = verified.userId;
    next();
  };
}

// Use inside any route that sits behind requireAuth
export function getUserId(res: Response): string {
  return res.locals.userId as string;
}
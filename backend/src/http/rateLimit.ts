import { rateLimit } from "express-rate-limit";
import type { RequestHandler } from "express";
import { sendError } from "./errors.js";

export interface LimitRule {
  windowMs: number;
  limit: number;
}

export interface RateLimitConfig {
  login: LimitRule;
  register: LimitRule;
  bvn: LimitRule;
  withdrawal: LimitRule;
  gift: LimitRule; // anyone can start a payment, so it is limited per client address
  claim: LimitRule;
  api: LimitRule; // everything else, except Kora's webhooks
}

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

export const PRODUCTION_LIMITS: RateLimitConfig = {
  login: { windowMs: 15 * MINUTE, limit: 10 },
  register: { windowMs: HOUR, limit: 10 },
  bvn: { windowMs: HOUR, limit: 5 }, // each check costs money
  withdrawal: { windowMs: HOUR, limit: 10 },
  api: { windowMs: MINUTE, limit: 300 },
    gift: { windowMs: HOUR, limit: 30 },
  claim: { windowMs: HOUR, limit: 20 },
};

function build(rule: LimitRule, keyGenerator?: (req: unknown, res: { locals: Record<string, unknown> }) => string): RequestHandler {
  return rateLimit({
    windowMs: rule.windowMs,
    limit: rule.limit,
    standardHeaders: "draft-7", // tells the client how many tries are left, and Retry-After when blocked
    legacyHeaders: false,
    ...(keyGenerator && { keyGenerator: keyGenerator as never }),
    handler: (_req, res) => {
      sendError(res, 429, "RATE_LIMITED", "Too many attempts. Please wait a few minutes and try again.");
    },
  });
}

// Counted per client address: for things anyone can reach
export const limitByIp = (rule: LimitRule): RequestHandler => build(rule);

// Counted per logged-in user: only use this after requireAuth has run
export const limitByUser = (rule: LimitRule): RequestHandler =>
  build(rule, (_req, res) => String(res.locals.userId ?? "anonymous"));
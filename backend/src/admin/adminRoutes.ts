import { Router } from "express";
import type { RequestHandler } from "express";
import { z } from "zod";
import { toCsv } from "./csv.js";
import { getUserId, requireAuth } from "../auth/authMiddleware.js";
import type { TokenOptions } from "../auth/token.js";
import type { Db } from "../db/client.js";

export interface AdminRouterDeps {
  db: Db;
  jwt: TokenOptions;
}

const resolveSchema = z.object({
  outcome: z.enum(["CLEARED", "ACTIONED"]),
  note: z.string().trim().min(3, "Say what you decided and why").max(500),
});
const freezeSchema = z.object({ reason: z.string().trim().min(3, "Give a reason").max(300) });
const refundDoneSchema = z.object({ note: z.string().trim().min(3, "Say how the money was sent back").max(300) });
// Records kept for audit. Dates are YYYY-MM-DD; the range is at most a year and defaults to the last 30 days.
const MAX_EXPORT_ROWS = 50_000;
const exportSchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use the date format YYYY-MM-DD").optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use the date format YYYY-MM-DD").optional(),
});
function exportRange(query: unknown): { from: Date; to: Date } | string {
  const parsed = exportSchema.safeParse(query);
  if (!parsed.success) return parsed.error.issues[0]?.message ?? "Check the dates";
  const day = 24 * 60 * 60 * 1000;
  const to = parsed.data.to ? new Date(`${parsed.data.to}T23:59:59.999+01:00`) : new Date();
  const from = parsed.data.from ? new Date(`${parsed.data.from}T00:00:00.000+01:00`) : new Date(to.getTime() - 30 * day);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return "Check the dates";
  if (from > to) return "The start date must be before the end date";
  if (to.getTime() - from.getTime() > 366 * day) return "Choose a range of one year or less";
  return { from, to };
}
const sendCsv = (res: import("express").Response, name: string, body: string) => {
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${name}"`);
  res.send(body);
};

const listSchema = z.object({ status: z.enum(["OPEN", "CLEARED", "ACTIONED"]).default("OPEN") });

const invalid = (issues: string[]) => ({ error: { code: "INVALID_INPUT", message: "Please check the details you entered", issues } });
const notFound = { error: { code: "NOT_FOUND", message: "Not found" } };

// Only people marked as staff in the database. The flag cannot be set through the app.
function requireStaff(db: Db, secret: string): RequestHandler[] {
  return [
    requireAuth(secret),
    async (_req, res, next) => {
      try {
        const user = await db.user.findUnique({ where: { id: getUserId(res) }, select: { isStaff: true } });
        if (!user?.isStaff) {
          res.status(403).json({ error: { code: "STAFF_ONLY", message: "This page is for 2kay staff" } });
          return;
        }
        next();
      } catch (error) {
        next(error);
      }
    },
  ];
}

export function createAdminRouter({ db, jwt }: AdminRouterDeps): Router {
  const router = Router();
  router.use(...requireStaff(db, jwt.secret));

  // Who is signed in as staff, so the page can show it
  router.get("/me", (_req, res) => {
    res.json({ staff: true });
  });

  router.get("/flags", async (req, res, next) => {
    try {
      const parsed = listSchema.safeParse(req.query);
      if (!parsed.success) {
        res.status(400).json(invalid(parsed.error.issues.map((i) => i.message)));
        return;
      }

      const flags = await db.reviewFlag.findMany({
        where: { status: parsed.data.status },
        orderBy: { createdAt: parsed.data.status === "OPEN" ? "asc" : "desc" }, // open ones: oldest first
        take: 100,
      });

      const giftIds = flags.filter((f) => f.subjectType === "GIFT").map((f) => f.subjectId);
      const withdrawalIds = flags.filter((f) => f.subjectType === "WITHDRAWAL").map((f) => f.subjectId);
      const [gifts, withdrawals] = await Promise.all([
        db.gift.findMany({
          where: { id: { in: giftIds } },
          select: {
            id: true, amountKobo: true, tokens: true, status: true, fundedAt: true, senderEmail: true, senderName: true, anonymous: true,
            recipient: { select: { platform: true, username: true, frozenAt: true, user: { select: { email: true } } } },
          },
        }),
        db.withdrawal.findMany({
          where: { id: { in: withdrawalIds } },
          select: {
            id: true, amountKobo: true, status: true, payoutCurrency: true, createdAt: true,
            identity: { select: { platform: true, username: true, frozenAt: true, user: { select: { email: true } } } },
          },
        }),
      ]);
      const giftById = new Map(gifts.map((g) => [g.id, g]));
      const withdrawalById = new Map(withdrawals.map((w) => [w.id, w]));

      res.json({
        flags: flags.map((f) => {
          const g = f.subjectType === "GIFT" ? giftById.get(f.subjectId) : undefined;
          const w = f.subjectType === "WITHDRAWAL" ? withdrawalById.get(f.subjectId) : undefined;
          const handle = g?.recipient ?? w?.identity;
          return {
            id: f.id,
            kind: f.kind,
            detail: f.detail,
            status: f.status,
            note: f.note,
            createdAt: f.createdAt,
            resolvedAt: f.resolvedAt,
            identityId: f.identityId,
            subject: g
              ? { type: "GIFT", amountKobo: g.amountKobo, tokens: g.tokens, status: g.status, at: g.fundedAt, senderEmail: g.senderEmail, senderName: g.anonymous ? null : g.senderName }
              : w
                ? { type: "WITHDRAWAL", amountKobo: w.amountKobo, status: w.status, at: w.createdAt, payoutCurrency: w.payoutCurrency }
                : { type: f.subjectType },
            handle: handle ? { platform: handle.platform, username: handle.username, frozen: handle.frozenAt !== null, ownerEmail: handle.user?.email ?? null } : null,
          };
        }),
      });
    } catch (error) {
      next(error);
    }
  });

  // Mark a flag as looked at. Only an open flag can be resolved, and only once.
  router.post("/flags/:id/resolve", async (req, res, next) => {
    try {
      const parsed = resolveSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json(invalid(parsed.error.issues.map((i) => i.message)));
        return;
      }
      const { count } = await db.reviewFlag.updateMany({
        where: { id: String(req.params.id), status: "OPEN" },
        data: { status: parsed.data.outcome, note: parsed.data.note, resolvedAt: new Date(), resolvedById: getUserId(res) },
      });
      if (count === 0) {
        res.status(404).json(notFound);
        return;
      }
      res.json({ resolved: true });
    } catch (error) {
      next(error);
    }
  });

  // Gifts nobody claimed in time. The money is already off the handle; staff send it back and mark it done.
  router.get("/refunds", async (_req, res, next) => {
    try {
      const gifts = await db.gift.findMany({
        where: { status: "REFUND_DUE" },
        orderBy: { fundedAt: "asc" },
        take: 100,
        select: {
          id: true, amountKobo: true, paymentCurrency: true, paymentAmount: true, senderEmail: true, fundedAt: true, koraReference: true,
          recipient: { select: { platform: true, username: true } },
        },
      });
      res.json({ refunds: gifts });
    } catch (error) {
      next(error);
    }
  });

  router.post("/refunds/:id/done", async (req, res, next) => {
    try {
      const parsed = refundDoneSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json(invalid(parsed.error.issues.map((i) => i.message)));
        return;
      }
      const { count } = await db.gift.updateMany({
        where: { id: String(req.params.id), status: "REFUND_DUE" },
        data: { status: "REFUNDED", refundedAt: new Date(), refundNote: parsed.data.note },
      });
      if (count === 0) {
        res.status(404).json(notFound);
        return;
      }
      res.json({ refunded: true });
    } catch (error) {
      next(error);
    }
  });

  // Every paid or attempted gift in a date range, for audits and for answering a regulator
  router.get("/export/gifts.csv", async (req, res, next) => {
    try {
      const range = exportRange(req.query);
      if (typeof range === "string") {
        res.status(400).json(invalid([range]));
        return;
      }
      const gifts = await db.gift.findMany({
        where: { createdAt: { gte: range.from, lte: range.to } },
        orderBy: { createdAt: "asc" },
        take: MAX_EXPORT_ROWS,
        select: {
          id: true, createdAt: true, fundedAt: true, status: true, amountKobo: true, tokens: true, paymentCurrency: true, paymentAmount: true,
          senderEmail: true, senderId: true, campaignId: true, batchId: true, koraReference: true, refundedAt: true,
          recipient: { select: { platform: true, username: true } },
        },
      });
      sendCsv(res, "2kay-gifts.csv", toCsv(
        ["id", "created_at", "funded_at", "status", "amount_kobo", "tokens", "paid_currency", "paid_amount_minor", "sender_email", "sender_account_id", "platform", "handle", "fundraiser_id", "bulk_batch_id", "kora_reference", "refunded_at"],
        gifts.map((g) => [g.id, g.createdAt, g.fundedAt, g.status, g.amountKobo, g.tokens, g.paymentCurrency, g.paymentAmount, g.senderEmail, g.senderId, g.recipient.platform, g.recipient.username, g.campaignId, g.batchId, g.koraReference, g.refundedAt])
      ));
    } catch (error) {
      next(error);
    }
  });

  // Withdrawals in a date range. Account numbers are cut to the last four digits, and Kora's raw error text is never included.
  router.get("/export/withdrawals.csv", async (req, res, next) => {
    try {
      const range = exportRange(req.query);
      if (typeof range === "string") {
        res.status(400).json(invalid([range]));
        return;
      }
      const rows = await db.withdrawal.findMany({
        where: { createdAt: { gte: range.from, lte: range.to } },
        orderBy: { createdAt: "asc" },
        take: MAX_EXPORT_ROWS,
        select: {
          id: true, createdAt: true, status: true, amountKobo: true, payoutCurrency: true, payoutAmount: true, fxRate: true,
          destinationType: true, destinationCode: true, destinationAccount: true, destinationName: true, payoutReference: true,
          user: { select: { email: true } },
          identity: { select: { platform: true, username: true } },
        },
      });
      sendCsv(res, "2kay-withdrawals.csv", toCsv(
        ["id", "created_at", "status", "amount_kobo", "payout_currency", "payout_amount_minor", "fx_rate", "destination_type", "destination_code", "destination_last4", "destination_name", "payout_reference", "account_email", "platform", "handle"],
        rows.map((w) => [w.id, w.createdAt, w.status, w.amountKobo, w.payoutCurrency, w.payoutAmount, w.fxRate, w.destinationType, w.destinationCode, w.destinationAccount.slice(-4), w.destinationName, w.payoutReference, w.user.email, w.identity.platform, w.identity.username])
      ));
    } catch (error) {
      next(error);
    }
  });

  router.post("/identities/:id/freeze", async (req, res, next) => {
    try {
      const parsed = freezeSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json(invalid(parsed.error.issues.map((i) => i.message)));
        return;
      }
      const { count } = await db.socialIdentity.updateMany({
        where: { id: String(req.params.id), frozenAt: null },
        data: { frozenAt: new Date(), frozenReason: parsed.data.reason, frozenById: getUserId(res) },
      });
      if (count === 0) {
        res.status(404).json(notFound);
        return;
      }
      console.warn(`[admin] handle ${String(req.params.id)} frozen by ${getUserId(res)}`);
      res.json({ frozen: true });
    } catch (error) {
      next(error);
    }
  });

  router.post("/identities/:id/unfreeze", async (req, res, next) => {
    try {
      const { count } = await db.socialIdentity.updateMany({
        where: { id: String(req.params.id), frozenAt: { not: null } },
        data: { frozenAt: null, frozenReason: null, frozenById: null },
      });
      if (count === 0) {
        res.status(404).json(notFound);
        return;
      }
      console.warn(`[admin] handle ${String(req.params.id)} unfrozen by ${getUserId(res)}`);
      res.json({ frozen: false });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
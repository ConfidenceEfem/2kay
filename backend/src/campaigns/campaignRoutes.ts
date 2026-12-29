import { randomBytes } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { getUserId, requireAuth } from "../auth/authMiddleware.js";
import type { TokenOptions } from "../auth/token.js";
import type { Db } from "../db/client.js";

export interface CampaignRouterDeps {
  db: Db;
  jwt: TokenOptions;
}

const createSchema = z.object({
  identityId: z.string().min(1, "Choose the handle that receives the money"),
  title: z.string().trim().min(3, "Give your fundraiser a title of at least 3 characters").max(80, "The title can be at most 80 characters"),
  story: z.string().trim().max(1000, "The story can be at most 1000 characters").default(""),
  goalTokens: z.number().int().min(1).max(100_000, "The goal is too large").optional(),
  // The last day people can give, as YYYY-MM-DD. The raised money can be withdrawn after the end of that day.
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose an end date"),
});

export const MAX_CAMPAIGN_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

// A date means the end of that day in Nigeria (UTC+1, which has no daylight saving)
export function endOfDay(date: string): Date {
  return new Date(`${date}T23:59:59.999+01:00`);
}

export function validateEndDate(date: string, now: Date = new Date()): string | null {
  const endsAt = endOfDay(date);
  if (Number.isNaN(endsAt.getTime())) return "Choose a valid end date";
  const todayInNigeria = new Date(now.getTime() + 60 * 60 * 1000).toISOString().slice(0, 10); // UTC+1
  if (date <= todayInNigeria) return "The end date must be at least tomorrow";
  if (endsAt.getTime() > now.getTime() + MAX_CAMPAIGN_DAYS * DAY_MS) return `A fundraiser can run for at most ${MAX_CAMPAIGN_DAYS} days`;
  return null;
}

// "My final-year school fees" -> "my-final-year-school-fees-3fa9c1d2"
export function makeSlug(title: string): string {
  const words = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
  return `${words || "fundraiser"}-${randomBytes(4).toString("hex")}`;
}

const notFound = { error: { code: "NOT_FOUND", message: "Fundraiser not found" } };

export function createCampaignRouter({ db, jwt }: CampaignRouterDeps): Router {
  const router = Router();

  // Only the person who has claimed a handle can raise money for it
  router.post("/", requireAuth(jwt.secret), async (req, res, next) => {
    try {
      const parsed = createSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: { code: "INVALID_INPUT", message: "Please check the details you entered", issues: parsed.error.issues.map((i) => i.message) },
        });
        return;
      }

      const { identityId, title, story, goalTokens, endDate } = parsed.data;
      const dateProblem = validateEndDate(endDate);
      if (dateProblem) {
        res.status(400).json({ error: { code: "INVALID_INPUT", message: "Please check the details you entered", issues: [dateProblem] } });
        return;
      }

      const identity = await db.socialIdentity.findUnique({ where: { id: identityId }, select: { userId: true } });
      if (!identity || identity.userId !== getUserId(res)) {
        res.status(403).json({ error: { code: "NOT_YOUR_HANDLE", message: "You can only raise money for a handle you've claimed" } });
        return;
      }

      const campaign = await db.campaign.create({
        data: { slug: makeSlug(title), title, story, goalTokens, identityId, endsAt: endOfDay(endDate) },
        select: { id: true, slug: true, title: true, endsAt: true },
      });
      res.status(201).json({ campaign });
    } catch (error) {
      next(error);
    }
  });

  // The logged-in person's own fundraisers, with how much each has raised
  router.get("/mine", requireAuth(jwt.secret), async (_req, res, next) => {
    try {
      const campaigns = await db.campaign.findMany({
        where: { identity: { userId: getUserId(res) } },
        orderBy: { createdAt: "desc" },
        select: { id: true, slug: true, title: true, goalTokens: true, closedAt: true, endsAt: true },
      });

      const totals = await db.gift.groupBy({
        by: ["campaignId"],
        where: { campaignId: { in: campaigns.map((c) => c.id) }, status: "FUNDED" },
        _sum: { tokens: true },
      });
      const raised = new Map(totals.map((t) => [t.campaignId, t._sum.tokens ?? 0]));

      res.json({
        campaigns: campaigns.map(({ closedAt, ...c }) => ({
          ...c,
          closed: closedAt !== null || (c.endsAt !== null && c.endsAt <= new Date()), // closed by the owner, or the end date has passed
          raisedTokens: raised.get(c.id) ?? 0,
        })),
      });
    } catch (error) {
      next(error);
    }
  });

  router.post("/:id/close", requireAuth(jwt.secret), async (req, res, next) => {
    try {
      const { count } = await db.campaign.updateMany({
        where: { id: String(req.params.id), closedAt: null, identity: { userId: getUserId(res) } },
        data: { closedAt: new Date() },
      });
      if (count === 0) {
        res.status(404).json(notFound);
        return;
      }
      res.json({ closed: true });
    } catch (error) {
      next(error);
    }
  });

  // Public: anyone with the link can see the page. Emails are never returned, and an
  // anonymous giver is shown as "Someone".
  router.get("/:slug", async (req, res, next) => {
    try {
      const campaign = await db.campaign.findUnique({
        where: { slug: String(req.params.slug) },
        select: {
          id: true,
          title: true,
          story: true,
          goalTokens: true,
          closedAt: true,
          endsAt: true,
          identity: { select: { platform: true, username: true } },
        },
      });
      if (!campaign) {
        res.status(404).json(notFound);
        return;
      }

      const where = { campaignId: campaign.id, status: "FUNDED" } as const;
      const [totals, recent] = await Promise.all([
        db.gift.aggregate({ where, _sum: { tokens: true }, _count: true }),
        db.gift.findMany({
          where,
          orderBy: { fundedAt: "desc" },
          take: 10,
          select: { tokens: true, message: true, anonymous: true, senderName: true, fundedAt: true },
        }),
      ]);

      res.json({
        campaign: {
          title: campaign.title,
          story: campaign.story,
          goalTokens: campaign.goalTokens,
          closed: campaign.closedAt !== null || (campaign.endsAt !== null && campaign.endsAt <= new Date()),
          endsAt: campaign.endsAt,
          raisedTokens: totals._sum.tokens ?? 0,
          supporterCount: totals._count,
          handle: campaign.identity,
        },
        supporters: recent.map((g) => ({
          name: g.anonymous ? null : g.senderName,
          tokens: g.tokens,
          message: g.message,
          fundedAt: g.fundedAt,
        })),
      });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
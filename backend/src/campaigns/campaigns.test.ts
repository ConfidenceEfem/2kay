import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import request from "supertest";
import { createApp } from "../app.js";
import { signToken } from "../auth/token.js";
import type { Db } from "../db/client.js";
import { createGift, GiftError } from "../gifts/giftService.js";
import { createTestDb, hasTestDb, resetDb } from "../test/db.js";
import { makeSlug } from "./campaignRoutes.js";

const jwt = { secret: "s".repeat(32), expiresInSeconds: 60 };

describe("makeSlug", () => {
  it("turns a title into a readable, unique link", () => {
    expect(makeSlug("My final-year School Fees!")).toMatch(/^my-final-year-school-fees-[0-9a-f]{8}$/);
    expect(makeSlug("!!!")).toMatch(/^fundraiser-[0-9a-f]{8}$/);
    expect(makeSlug("same title")).not.toBe(makeSlug("same title"));
  });
});

describe.skipIf(!hasTestDb)("fundraisers", () => {
  let db: Db;
  let owner: { id: string };
  let other: { id: string };
  let identityId: string;
  let unclaimedId: string;

  beforeAll(() => {
    db = createTestDb();
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  beforeEach(async () => {
    await resetDb(db);
    owner = await db.user.create({ data: { email: "owner@example.com", passwordHash: "x" } });
    other = await db.user.create({ data: { email: "other@example.com", passwordHash: "x" } });
    identityId = (await db.socialIdentity.create({ data: { platform: "X", username: "ada", userId: owner.id } })).id;
    unclaimedId = (await db.socialIdentity.create({ data: { platform: "X", username: "nobody" } })).id;
  });

  const app = () => createApp({ db, jwt });
  const as = (user: { id: string }, req: request.Test) => req.set("Authorization", `Bearer ${signToken(user.id, jwt)}`);

  const create = (user: { id: string }, body: object) => as(user, request(app()).post("/campaigns").send(body));
  const valid = () => ({ identityId, title: "School fees", story: "Help me finish", goalTokens: 100 });

  async function fundedGift(campaignId: string, extra: object) {
    return db.gift.create({
      data: { tokens: 10, amountKobo: 100_000, paymentCurrency: "NGN", recipientId: identityId, campaignId, status: "FUNDED", fundedAt: new Date(), senderEmail: "giver@example.com", koraReference: `ref_${Math.random()}`, ...extra },
    });
  }

  it("lets the owner of a claimed handle start a fundraiser", async () => {
    const response = await create(owner, valid());

    expect(response.status).toBe(201);
    expect(response.body.campaign.slug).toMatch(/^school-fees-[0-9a-f]{8}$/);
  });

  it("refuses anyone else, an unclaimed handle, a missing login and a bad title", async () => {
    expect((await create(other, valid())).status).toBe(403);
    expect((await create(owner, { ...valid(), identityId: unclaimedId })).status).toBe(403);
    expect((await request(app()).post("/campaigns").send(valid())).status).toBe(401);
    expect((await create(owner, { ...valid(), title: "x" })).status).toBe(400);
  });

  it("shows a public page with totals from paid gifts only, never emails, and hides anonymous givers", async () => {
    const { slug } = (await create(owner, valid())).body.campaign;
    const campaign = await db.campaign.findUniqueOrThrow({ where: { slug } });
    await fundedGift(campaign.id, { senderName: "Tolu", message: "Good luck" });
    await fundedGift(campaign.id, { senderName: "Hidden", anonymous: true });
    await db.gift.create({
      data: { tokens: 50, amountKobo: 500_000, paymentCurrency: "NGN", recipientId: identityId, campaignId: campaign.id, senderEmail: "pending@example.com", koraReference: "ref_pending" },
    });

    const page = await request(app()).get(`/campaigns/${slug}`);

    expect(page.status).toBe(200);
    expect(page.body.campaign.raisedTokens).toBe(20);
    expect(page.body.campaign.supporterCount).toBe(2);
    expect(page.body.campaign.handle).toEqual({ platform: "X", username: "ada" });
    expect(page.body.supporters.map((s: { name: string | null }) => s.name)).toEqual(expect.arrayContaining([null, "Tolu"]));
    expect(JSON.stringify(page.body)).not.toContain("Hidden");
    expect(JSON.stringify(page.body)).not.toContain("@example.com");

    expect((await request(app()).get("/campaigns/nope")).status).toBe(404);
  });

  it("sends a gift for a fundraiser to that fundraiser's handle, whatever handle was sent", async () => {
    const { slug } = (await create(owner, valid())).body.campaign;

    const gift = await createGift(db, { id: null, email: "giver@example.com" }, { platform: "TELEGRAM", username: "someone_else", tokens: 5, paymentCurrency: "NGN", campaignSlug: slug });

    expect(gift.recipient).toEqual({ platform: "X", username: "ada" });
    const stored = await db.gift.findUniqueOrThrow({ where: { id: gift.id } });
    expect(stored.campaignId).not.toBeNull();
    expect(await db.socialIdentity.count({ where: { username: "someone_else" } })).toBe(0);
  });

  it("stops taking gifts once the owner ends the fundraiser, and only the owner can end it", async () => {
    const { id, slug } = (await create(owner, valid())).body.campaign;

    expect((await as(other, request(app()).post(`/campaigns/${id}/close`))).status).toBe(404);
    expect((await as(owner, request(app()).post(`/campaigns/${id}/close`))).status).toBe(200);

    await expect(
      createGift(db, { id: null, email: "giver@example.com" }, { platform: "X", username: "ada", tokens: 5, paymentCurrency: "NGN", campaignSlug: slug })
    ).rejects.toBeInstanceOf(GiftError);
  });

  it("lists the owner's fundraisers with what each has raised", async () => {
    const { id } = (await create(owner, valid())).body.campaign;
    await fundedGift(id, {});

    const mine = await as(owner, request(app()).get("/campaigns/mine"));
    expect(mine.body.campaigns).toHaveLength(1);
    expect(mine.body.campaigns[0]).toMatchObject({ title: "School fees", raisedTokens: 10, closed: false });

    expect((await as(other, request(app()).get("/campaigns/mine"))).body.campaigns).toHaveLength(0);
  });
});
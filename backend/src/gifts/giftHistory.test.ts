import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import request from "supertest";
import { createApp } from "../app.js";
import { signToken } from "../auth/token.js";
import type { Db } from "../db/client.js";
import type { KoraClient } from "../kora/koraClient.js";
import { createTestDb, hasTestDb, resetDb } from "../test/db.js";

const jwt = { secret: "s".repeat(32), expiresInSeconds: 60 };

describe.skipIf(!hasTestDb)("gift history", () => {
  let db: Db;
  let sender: { id: string };
  let owner: { id: string };
  let stranger: { id: string };
  let identityId: string;

  beforeAll(() => {
    db = createTestDb();
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  beforeEach(async () => {
    await resetDb(db);
    sender = await db.user.create({ data: { email: "sender@example.com", passwordHash: "x" } });
    owner = await db.user.create({ data: { email: "owner@example.com", passwordHash: "x" } });
    stranger = await db.user.create({ data: { email: "stranger@example.com", passwordHash: "x" } });
    const identity = await db.socialIdentity.create({ data: { platform: "X", username: "ada", userId: owner.id } });
    identityId = identity.id;

    const base = { tokens: 5, amountKobo: 50_000, paymentCurrency: "NGN", recipientId: identityId };
    await db.gift.create({ data: { ...base, koraReference: "ref_named", senderEmail: "sender@example.com", senderId: sender.id, status: "FUNDED", fundedAt: new Date(), senderName: "Tolu", message: "Enjoy" } });
    await db.gift.create({ data: { ...base, koraReference: "ref_anon", senderEmail: "secret@example.com", senderId: sender.id, status: "FUNDED", fundedAt: new Date(), senderName: "Hidden", anonymous: true } });
    await db.gift.create({ data: { ...base, koraReference: "ref_pending", senderEmail: "sender@example.com", senderId: sender.id } });
  });

   const app = () =>
    createApp({ db, jwt, kora: {} as KoraClient, koraSecretKey: "k", frontendUrl: "http://localhost:5173", backendUrl: "https://api.example.com", bcryptCost: 4 });
  const as = (user: { id: string }, req: request.Test) => req.set("Authorization", `Bearer ${signToken(user.id, jwt)}`);

  it("requires login for both lists", async () => {
    expect((await request(app()).get("/gifts/sent")).status).toBe(401);
    expect((await request(app()).get("/gifts/received")).status).toBe(401);
  });

  it("lists only the gifts the person sent, including unpaid ones", async () => {
    const mine = await as(sender, request(app()).get("/gifts/sent"));
    expect(mine.status).toBe(200);
    expect(mine.body.gifts).toHaveLength(3);

    const theirs = await as(stranger, request(app()).get("/gifts/sent"));
    expect(theirs.body.gifts).toHaveLength(0);
  });

  it("lists only paid gifts to the owner of the handle, hiding anonymous senders and emails", async () => {
    const response = await as(owner, request(app()).get("/gifts/received"));

    expect(response.status).toBe(200);
    expect(response.body.gifts).toHaveLength(2);
    expect(response.body.gifts.map((g: { from: string | null }) => g.from)).toEqual(expect.arrayContaining([null, "Tolu"]));
    expect(JSON.stringify(response.body)).not.toContain("Hidden");
    expect(JSON.stringify(response.body)).not.toContain("@example.com");

    const other = await as(stranger, request(app()).get("/gifts/received"));
    expect(other.body.gifts).toHaveLength(0);
  });
});
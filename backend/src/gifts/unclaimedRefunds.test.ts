import { describe, it, expect, vi, beforeAll, beforeEach, afterAll, afterEach } from "vitest";
import request from "supertest";
import { createApp } from "../app.js";
import { signToken } from "../auth/token.js";
import type { Db } from "../db/client.js";
import { verifyIdentityLedger } from "../ledger/ledgerService.js";
import { createTestDb, hasTestDb, resetDb } from "../test/db.js";
import { payoutKora } from "../test/fixtures.js";
import { createGift, fundGift } from "./giftService.js";
import { sweepUnclaimedGifts } from "./unclaimedRefunds.js";

const jwt = { secret: "s".repeat(32), expiresInSeconds: 60 };
const DAY = 24 * 60 * 60 * 1000;

describe.skipIf(!hasTestDb)("unclaimed gift refunds", () => {
  let db: Db;
  let sender: { id: string; email: string };

  beforeAll(() => {
    db = createTestDb();
  });
  beforeEach(async () => {
    await resetDb(db);
    const u = await db.user.create({ data: { email: "sender@example.com", passwordHash: "x" } });
    sender = { id: u.id, email: u.email };
  });
  afterEach(() => vi.restoreAllMocks());
  afterAll(async () => {
    await db.$disconnect();
  });

  async function paid(username = "ghost", tokens = 5) {
    const gift = await createGift(db, sender, { platform: "TELEGRAM", username, tokens, paymentCurrency: "NGN" });
    await fundGift(db, gift.koraReference);
    return gift;
  }
  const age = (id: string, days: number) => db.gift.update({ where: { id }, data: { fundedAt: new Date(Date.now() - days * DAY) } });
  const handle = (username = "ghost") => db.socialIdentity.findUniqueOrThrow({ where: { platform_username: { platform: "TELEGRAM", username } } });

  it("moves an old gift to an unclaimed handle to REFUND_DUE and takes the money off the handle", async () => {
    const gift = await paid();
    await age(gift.id, 31);
    expect(await sweepUnclaimedGifts(db)).toEqual({ moved: 1 });
    expect((await db.gift.findUniqueOrThrow({ where: { id: gift.id } })).status).toBe("REFUND_DUE");
    const h = await handle();
    expect(h.balanceKobo).toBe(0);
    expect((await db.$transaction((tx) => verifyIdentityLedger(tx, h.id))).consistent).toBe(true);
  });

  it("leaves recent gifts alone", async () => {
    const gift = await paid();
    await age(gift.id, 29);
    expect(await sweepUnclaimedGifts(db)).toEqual({ moved: 0 });
    expect((await handle()).balanceKobo).toBe(50_000);
  });

  it("leaves gifts to a claimed handle alone", async () => {
    const gift = await paid();
    const owner = await db.user.create({ data: { email: "owner@example.com", passwordHash: "x" } });
    await db.socialIdentity.update({ where: { id: (await handle()).id }, data: { userId: owner.id } });
    await age(gift.id, 90);
    expect(await sweepUnclaimedGifts(db)).toEqual({ moved: 0 });
    expect((await handle()).balanceKobo).toBe(50_000);
  });

  it("moves each gift once, however often it runs", async () => {
    const gift = await paid();
    await age(gift.id, 40);
    await Promise.all([sweepUnclaimedGifts(db), sweepUnclaimedGifts(db)]);
    await sweepUnclaimedGifts(db);
    expect(await db.ledgerEntry.count({ where: { type: "GIFT_REFUND" } })).toBe(1);
    expect((await handle()).balanceKobo).toBe(0);
  });

  it("only takes back the old gift when a handle has several", async () => {
    const old = await paid("ghost", 5);
    await paid("ghost", 3);
    await age(old.id, 35);
    await sweepUnclaimedGifts(db);
    expect((await handle()).balanceKobo).toBe(30_000);
  });

  describe("staff", () => {
    it("lists refunds due and marks them sent, once, staff only", async () => {
      const app = createApp({ db, jwt, kora: payoutKora().kora, koraSecretKey: "k", backendUrl: "http://localhost" });
      const staff = await db.user.create({ data: { email: "staff@2kay.test", passwordHash: "x", isStaff: true } });
      const auth = { Authorization: `Bearer ${signToken(staff.id, jwt)}` };
      const gift = await paid();
      await age(gift.id, 31);
      await sweepUnclaimedGifts(db);

      expect((await request(app).get("/admin/refunds").set({ Authorization: `Bearer ${signToken(sender.id, jwt)}` })).status).toBe(403);
      const list = await request(app).get("/admin/refunds").set(auth);
      expect(list.body.refunds).toHaveLength(1);
      expect(list.body.refunds[0]).toMatchObject({ id: gift.id, amountKobo: 50_000, senderEmail: "sender@example.com", recipient: { username: "ghost" } });

      expect((await request(app).post(`/admin/refunds/${gift.id}/done`).set(auth).send({ note: "" })).status).toBe(400);
      expect((await request(app).post(`/admin/refunds/${gift.id}/done`).set(auth).send({ note: "Sent by bank transfer" })).status).toBe(200);
      expect((await request(app).post(`/admin/refunds/${gift.id}/done`).set(auth).send({ note: "again" })).status).toBe(404);
      expect(await db.gift.findUniqueOrThrow({ where: { id: gift.id } })).toMatchObject({ status: "REFUNDED", refundNote: "Sent by bank transfer" });
      expect((await request(app).get("/admin/refunds").set(auth)).body.refunds).toHaveLength(0);
    });
  });
});
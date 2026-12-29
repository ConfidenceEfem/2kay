import { describe, it, expect, vi, beforeAll, beforeEach, afterAll, afterEach } from "vitest";
import request from "supertest";
import { createApp } from "../app.js";
import { signToken } from "../auth/token.js";
import type { Db } from "../db/client.js";
import { createGift, fundGift } from "../gifts/giftService.js";
import { createTestDb, hasTestDb, resetDb } from "../test/db.js";
import { createVerifiedUser, payoutKora, withdrawalInput } from "../test/fixtures.js";
import { requestWithdrawal, WithdrawalError } from "../withdrawals/withdrawalService.js";

const jwt = { secret: "s".repeat(32), expiresInSeconds: 60 };

describe.skipIf(!hasTestDb)("review flags and the staff queue", () => {
  let db: Db;
  const nin = { kycVerifiedAt: new Date(), ninVerifiedAt: new Date() };

  beforeAll(() => {
    db = createTestDb();
  });
  beforeEach(async () => {
    await resetDb(db);
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());
  afterAll(async () => {
    await db.$disconnect();
  });

  async function paidGift(sender: { id: string; email: string }, tokens: number, username = "ada_lovelace") {
    const gift = await createGift(db, sender, { platform: "TELEGRAM", username, tokens, paymentCurrency: "NGN" });
    await fundGift(db, gift.koraReference);
    return gift;
  }
  const mkSender = (data = {}) =>
    db.user.create({ data: { email: "sender@example.com", passwordHash: "x", ...data } }).then((u) => ({ id: u.id, email: u.email }));

  describe("flags", () => {
    it("flags nothing for an ordinary gift", async () => {
      await paidGift(await mkSender(), 5);
      expect(await db.reviewFlag.count()).toBe(0);
    });

    it("flags a large gift once, even if payment is confirmed twice", async () => {
      const sender = await mkSender(nin);
      const gift = await paidGift(sender, 400); // N40,000
      await fundGift(db, gift.koraReference);
      const flags = await db.reviewFlag.findMany();
      expect(flags).toHaveLength(1);
      expect(flags[0]).toMatchObject({ kind: "LARGE_GIFT", subjectType: "GIFT", subjectId: gift.id, status: "OPEN" });
    });

    it("flags the fifth gift from one sender to one handle in a day", async () => {
      const sender = await mkSender();
      for (let i = 0; i < 4; i++) await paidGift(sender, 1);
      expect(await db.reviewFlag.count()).toBe(0);
      await paidGift(sender, 1);
      expect((await db.reviewFlag.findMany()).map((f) => f.kind)).toEqual(["RAPID_REPEAT"]);
    });

    it("flags a gift sent to your own handle, but still pays it", async () => {
      const { userId, identityId } = await createVerifiedUser(db, { balanceKobo: 0 });
      const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
      await paidGift({ id: user.id, email: user.email }, 5);
      expect((await db.reviewFlag.findMany()).map((f) => f.kind)).toEqual(["SELF_GIFT"]);
      expect((await db.socialIdentity.findUniqueOrThrow({ where: { id: identityId } })).balanceKobo).toBe(50_000);
    });

    it("flags a large withdrawal and still sends it", async () => {
      const { userId, identityId } = await createVerifiedUser(db, { balanceKobo: 30_000_000 });
      await db.user.update({ where: { id: userId }, data: { ninVerifiedAt: new Date() } });
      const { kora } = payoutKora();
      const w = await requestWithdrawal(db, { kora }, { id: userId }, withdrawalInput(identityId, { tokens: 2000 }));
      const flags = await db.reviewFlag.findMany();
      expect(flags).toHaveLength(1);
      expect(flags[0]).toMatchObject({ kind: "LARGE_WITHDRAWAL", subjectType: "WITHDRAWAL", subjectId: w.id, identityId });
    });
  });

  describe("frozen handles", () => {
    it("block withdrawals but keep the balance and still receive gifts", async () => {
      const { userId, identityId } = await createVerifiedUser(db);
      await db.socialIdentity.update({ where: { id: identityId }, data: { frozenAt: new Date(), frozenReason: "checking" } });
      const { kora } = payoutKora();
      await expect(requestWithdrawal(db, { kora }, { id: userId }, withdrawalInput(identityId))).rejects.toMatchObject({
        code: "IDENTITY_FROZEN",
      });
      expect(await db.withdrawal.count()).toBe(0);
      expect((await db.socialIdentity.findUniqueOrThrow({ where: { id: identityId } })).balanceKobo).toBe(100_000);
      await paidGift(await mkSender(), 5);
      expect((await db.socialIdentity.findUniqueOrThrow({ where: { id: identityId } })).balanceKobo).toBe(150_000);
    });

    it("is a WithdrawalError", () => {
      expect(new WithdrawalError("IDENTITY_FROZEN")).toBeInstanceOf(Error);
    });
  });

  describe("staff routes", () => {
    let app: ReturnType<typeof createApp>;
    let staffToken: string;
    let plainToken: string;
    let identityId: string;

    beforeEach(async () => {
      app = createApp({ db, jwt, kora: payoutKora().kora, koraSecretKey: "k", backendUrl: "http://localhost" });
      const staff = await db.user.create({ data: { email: "staff@2kay.test", passwordHash: "x", isStaff: true } });
      const plain = await db.user.create({ data: { email: "plain@2kay.test", passwordHash: "x" } });
      staffToken = signToken(staff.id, jwt);
      plainToken = signToken(plain.id, jwt);
      ({ identityId } = await createVerifiedUser(db, { email: "owner@2kay.test", balanceKobo: 0 }));
      await paidGift(await mkSender(nin), 400);
    });

    const as = (token: string) => ({ Authorization: `Bearer ${token}` });

    it("turns away signed-out people and non-staff", async () => {
      expect((await request(app).get("/admin/flags")).status).toBe(401);
      const res = await request(app).get("/admin/flags").set(as(plainToken));
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe("STAFF_ONLY");
      expect((await request(app).post("/admin/identities/x/freeze").set(as(plainToken)).send({ reason: "no" })).status).toBe(403);
    });

    it("lists open flags with the gift and the handle", async () => {
      const res = await request(app).get("/admin/flags").set(as(staffToken));
      expect(res.status).toBe(200);
      expect(res.body.flags).toHaveLength(1);
      expect(res.body.flags[0]).toMatchObject({
        kind: "LARGE_GIFT",
        status: "OPEN",
        subject: { type: "GIFT", amountKobo: 4_000_000, senderEmail: "sender@example.com" },
        handle: { platform: "TELEGRAM", username: "ada_lovelace", frozen: false, ownerEmail: "owner@2kay.test" },
      });
    });

    it("resolves a flag once, with a note", async () => {
      const [flag] = await db.reviewFlag.findMany();
      const short = await request(app).post(`/admin/flags/${flag!.id}/resolve`).set(as(staffToken)).send({ outcome: "CLEARED", note: "" });
      expect(short.status).toBe(400);
      const ok = await request(app).post(`/admin/flags/${flag!.id}/resolve`).set(as(staffToken)).send({ outcome: "CLEARED", note: "Known buyer" });
      expect(ok.status).toBe(200);
      const again = await request(app).post(`/admin/flags/${flag!.id}/resolve`).set(as(staffToken)).send({ outcome: "ACTIONED", note: "changed mind" });
      expect(again.status).toBe(404);
      const saved = await db.reviewFlag.findUniqueOrThrow({ where: { id: flag!.id } });
      expect(saved).toMatchObject({ status: "CLEARED", note: "Known buyer" });
      expect(saved.resolvedById).not.toBeNull();
      expect((await request(app).get("/admin/flags").set(as(staffToken))).body.flags).toHaveLength(0);
      expect((await request(app).get("/admin/flags?status=CLEARED").set(as(staffToken))).body.flags).toHaveLength(1);
    });

    it("freezes and unfreezes a handle", async () => {
      const f = await request(app).post(`/admin/identities/${identityId}/freeze`).set(as(staffToken)).send({ reason: "Looks like a mule account" });
      expect(f.status).toBe(200);
      expect((await db.socialIdentity.findUniqueOrThrow({ where: { id: identityId } })).frozenReason).toBe("Looks like a mule account");
      expect((await request(app).post(`/admin/identities/${identityId}/freeze`).set(as(staffToken)).send({ reason: "again" })).status).toBe(404);
      const u = await request(app).post(`/admin/identities/${identityId}/unfreeze`).set(as(staffToken));
      expect(u.status).toBe(200);
      expect((await db.socialIdentity.findUniqueOrThrow({ where: { id: identityId } })).frozenAt).toBeNull();
    });
  });
});
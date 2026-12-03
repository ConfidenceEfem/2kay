import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import type { Db } from "../db/client.js";
import { verifyIdentityLedger } from "../ledger/ledgerService.js";
import { createTestDb, hasTestDb, resetDb } from "../test/db.js";
import { GiftError, createGift, failGift, fundGift } from "./giftService.js";

const input = {
  platform: "TELEGRAM",
  username: "ada_lovelace",
  tokens: 5,
  paymentCurrency: "USD",
};

describe.skipIf(!hasTestDb)("gift service", () => {
  let db: Db;
  let sender: { id: string; email: string };

  beforeAll(() => {
    db = createTestDb();
  });

  beforeEach(async () => {
    await resetDb(db);
    const user = await db.user.create({ data: { email: "sender@example.com", passwordHash: "x" } });
    sender = { id: user.id, email: user.email };
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  const identityBalance = async (username = "ada_lovelace") =>
    (await db.socialIdentity.findUniqueOrThrow({ where: { platform_username: { platform: "TELEGRAM", username } } }))
      .balanceKobo;

  describe("createGift", () => {
    it("saves a pending gift worth tokens x 10,000 kobo", async () => {
      const gift = await createGift(db, sender, input);

      expect(gift).toMatchObject({
        tokens: 5,
        amountKobo: 50_000,
        status: "PENDING",
        paymentCurrency: "USD",
        recipient: { platform: "TELEGRAM", username: "ada_lovelace" },
      });
      expect(gift.koraReference).toMatch(/^2kay_gift_[0-9a-f]{24}$/);
    });

    it("does not credit anyone until payment is confirmed", async () => {
      await createGift(db, sender, input);

      expect(await identityBalance()).toBe(0);
      expect(await db.ledgerEntry.count()).toBe(0);
    });

    it("records the sender's email from their account", async () => {
      const gift = await createGift(db, sender, input);
      const stored = await db.gift.findUniqueOrThrow({ where: { id: gift.id } });

      expect(stored.senderEmail).toBe("sender@example.com");
      expect(stored.senderId).toBe(sender.id);
    });

    it("reuses the same recipient for the same handle, however it is typed", async () => {
      await createGift(db, sender, input);
      await createGift(db, sender, { ...input, username: "@Ada_Lovelace" });

      expect(await db.socialIdentity.count()).toBe(1);
    });

    it("gives every gift its own payment reference", async () => {
      const first = await createGift(db, sender, input);
      const second = await createGift(db, sender, input);

      expect(first.koraReference).not.toBe(second.koraReference);
    });

    it("rejects invalid input and saves nothing", async () => {
      const error = await createGift(db, sender, { ...input, tokens: 0, username: "x" }).catch((e) => e);

      expect(error).toBeInstanceOf(GiftError);
      expect(error.code).toBe("INVALID_INPUT");
      expect(error.issues.length).toBeGreaterThanOrEqual(2);
      expect(await db.gift.count()).toBe(0);
      expect(await db.socialIdentity.count()).toBe(0);
    });
  });

  describe("fundGift", () => {
    it("marks the gift funded and credits the recipient", async () => {
      const gift = await createGift(db, sender, input);

      const result = await fundGift(db, gift.koraReference, { paymentAmount: 3_300, fxRate: 1_515.15 });

      expect(result).toEqual({ applied: true, giftId: gift.id, balanceKobo: 50_000 });

      const stored = await db.gift.findUniqueOrThrow({ where: { id: gift.id } });
      expect(stored.status).toBe("FUNDED");
      expect(stored.fundedAt).not.toBeNull();
      expect(stored.paymentAmount).toBe(3_300);
      expect(stored.fxRate).toBe(1_515.15);
      expect(await identityBalance()).toBe(50_000);
    });

    it("credits only once when the same payment is confirmed twice in a row", async () => {
      const gift = await createGift(db, sender, input);

      await fundGift(db, gift.koraReference);
      const second = await fundGift(db, gift.koraReference);

      expect(second).toEqual({ applied: false, giftId: gift.id });
      expect(await identityBalance()).toBe(50_000);
      expect(await db.ledgerEntry.count()).toBe(1);
    });

    it("credits only once when the same payment is confirmed at the same moment", async () => {
      const gift = await createGift(db, sender, input);

      const results = await Promise.all([fundGift(db, gift.koraReference), fundGift(db, gift.koraReference)]);

      expect(results.filter((r) => r.applied)).toHaveLength(1);
      expect(await identityBalance()).toBe(50_000);
      expect(await db.ledgerEntry.count()).toBe(1);
    });

    it("adds up when the same person receives several gifts", async () => {
      const first = await createGift(db, sender, input);
      const second = await createGift(db, sender, { ...input, tokens: 2 });

      await fundGift(db, first.koraReference);
      await fundGift(db, second.koraReference);

      expect(await identityBalance()).toBe(70_000);
    });

    it("throws for a reference that does not exist", async () => {
      await expect(fundGift(db, "2kay_gift_nope")).rejects.toMatchObject({ code: "GIFT_NOT_FOUND" });
    });

    it("keeps the balance equal to the ledger", async () => {
      const gift = await createGift(db, sender, input);
      await fundGift(db, gift.koraReference);
      await fundGift(db, gift.koraReference);

      const identity = await db.socialIdentity.findUniqueOrThrow({
        where: { platform_username: { platform: "TELEGRAM", username: "ada_lovelace" } },
      });
      const check = await verifyIdentityLedger(db, identity.id);
      expect(check.consistent).toBe(true);
    });
  });

  describe("failGift", () => {
    it("marks a pending gift as failed without crediting anyone", async () => {
      const gift = await createGift(db, sender, input);

      expect(await failGift(db, gift.koraReference)).toBe(true);
      expect((await db.gift.findUniqueOrThrow({ where: { id: gift.id } })).status).toBe("FAILED");
      expect(await identityBalance()).toBe(0);
    });

    it("never changes a gift that was already funded", async () => {
      const gift = await createGift(db, sender, input);
      await fundGift(db, gift.koraReference);

      expect(await failGift(db, gift.koraReference)).toBe(false);
      expect((await db.gift.findUniqueOrThrow({ where: { id: gift.id } })).status).toBe("FUNDED");
      expect(await identityBalance()).toBe(50_000);
    });

    it("still lets a confirmed payment fund a gift that was marked failed", async () => {
      const gift = await createGift(db, sender, input);
      await failGift(db, gift.koraReference);

      const result = await fundGift(db, gift.koraReference);

      expect(result.applied).toBe(true);
      expect(await identityBalance()).toBe(50_000);
    });
  });
});
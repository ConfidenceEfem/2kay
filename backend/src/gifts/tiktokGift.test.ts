import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import type { Db } from "../db/client.js";
import { createTestDb, hasTestDb, resetDb } from "../test/db.js";
import { createGift } from "./giftService.js";

describe.skipIf(!hasTestDb)("TikTok handles and pending claims in the database", () => {
  let db: Db;

  beforeAll(() => {
    db = createTestDb();
  });

  beforeEach(async () => {
    await resetDb(db);
    await db.pendingClaim.deleteMany();
  });

  afterAll(async () => {
    await db.pendingClaim.deleteMany();
    await db.$disconnect();
  });

  it("creates a gift for a TikTok handle, normalised", async () => {
    const gift = await createGift(
      db,
      { id: null, email: "guest@example.com" },
      { platform: "TIKTOK", username: "@Ada.Lovelace", tokens: 5, paymentCurrency: "USD" }
    );

    expect(gift.recipient).toEqual({ platform: "TIKTOK", username: "ada.lovelace" });
  });

  it("keeps the same handle on different platforms apart", async () => {
    const input = { username: "ada_lovelace", tokens: 5, paymentCurrency: "USD" };
    const sender = { id: null, email: "guest@example.com" };

    await createGift(db, sender, { ...input, platform: "TIKTOK" });
    await createGift(db, sender, { ...input, platform: "TELEGRAM" });

    expect(await db.socialIdentity.count()).toBe(2);
  });

  it("stores and returns a pending claim", async () => {
    const expiresAt = new Date(Date.now() + 60_000);
    await db.pendingClaim.create({
      data: { state: "state_1", userId: "user_1", identityId: "identity_1", platform: "TIKTOK", expiresAt },
    });

    const row = await db.pendingClaim.findUniqueOrThrow({ where: { state: "state_1" } });

    expect(row).toMatchObject({ userId: "user_1", identityId: "identity_1", platform: "TIKTOK", codeVerifier: null });
  });

  it("refuses two pending claims with the same state", async () => {
    const data = { state: "state_dup", userId: "u", identityId: "i", platform: "X" as const, expiresAt: new Date() };
    await db.pendingClaim.create({ data });

    await expect(db.pendingClaim.create({ data })).rejects.toThrow();
  });
});
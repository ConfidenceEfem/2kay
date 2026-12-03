import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import type { Db } from "../db/client.js";
import { postCredit } from "../ledger/ledgerService.js";
import { createTestDb, hasTestDb, resetDb } from "../test/db.js";
import { IdentityError, claimTelegramIdentity, listIdentities } from "./identityService.js";

const ada = { id: "777001", username: "ada_lovelace" };

describe.skipIf(!hasTestDb)("identity service", () => {
  let db: Db;
  let userA: string;
  let userB: string;

  beforeAll(() => {
    db = createTestDb();
  });

  beforeEach(async () => {
    await resetDb(db);
    userA = (await db.user.create({ data: { email: "a@example.com", passwordHash: "x" } })).id;
    userB = (await db.user.create({ data: { email: "b@example.com", passwordHash: "x" } })).id;
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  async function giftTo(username: string, amountKobo: number) {
    const identity = await db.socialIdentity.upsert({
      where: { platform_username: { platform: "TELEGRAM", username } },
      create: { platform: "TELEGRAM", username },
      update: {},
    });
    await db.$transaction((tx) =>
      postCredit(tx, {
        identityId: identity.id,
        amountKobo,
        type: "GIFT_CREDIT",
        refId: "g",
        idempotencyKey: `gift:${username}:${amountKobo}`,
      })
    );
    return identity;
  }

  it("links a handle that already holds a gift, and keeps its balance", async () => {
    await giftTo("ada_lovelace", 50_000);

    const claimed = await claimTelegramIdentity(db, userA, ada);

    expect(claimed).toMatchObject({ platform: "TELEGRAM", username: "ada_lovelace", balanceKobo: 50_000 });

    const stored = await db.socialIdentity.findUniqueOrThrow({ where: { id: claimed.id } });
    expect(stored.userId).toBe(userA);
    expect(stored.platformUserId).toBe("777001");
    expect(stored.verifiedAt).not.toBeNull();
  });

  it("creates the handle when nobody has gifted to it yet", async () => {
    const claimed = await claimTelegramIdentity(db, userA, ada);

    expect(claimed.balanceKobo).toBe(0);
    expect(await db.socialIdentity.count()).toBe(1);
  });

  it("is harmless to claim the same handle twice as the same user", async () => {
    await giftTo("ada_lovelace", 50_000);

    const first = await claimTelegramIdentity(db, userA, ada);
    const second = await claimTelegramIdentity(db, userA, ada);

    expect(second.id).toBe(first.id);
    expect(second.balanceKobo).toBe(50_000);
    expect(await db.socialIdentity.count()).toBe(1);
  });

  it("refuses a handle that another user already claimed", async () => {
    await claimTelegramIdentity(db, userA, ada);

    await expect(claimTelegramIdentity(db, userB, ada)).rejects.toBeInstanceOf(IdentityError);

    const stored = await db.socialIdentity.findFirstOrThrow();
    expect(stored.userId).toBe(userA);
  });

  it("refuses to give a handle's balance to a different Telegram account that reused the username", async () => {
    await claimTelegramIdentity(db, userA, ada);

    await expect(claimTelegramIdentity(db, userB, { id: "999999", username: "ada_lovelace" })).rejects.toMatchObject({
      code: "IDENTITY_TAKEN",
    });
  });

  it("refuses a Telegram account that already belongs to someone else", async () => {
    await claimTelegramIdentity(db, userA, ada);

    // The same Telegram account tries to attach itself to a second 2kay user under a new username
    await expect(claimTelegramIdentity(db, userB, { id: "777001", username: "ada_new_name" })).rejects.toMatchObject({
      code: "IDENTITY_TAKEN",
    });
    expect(await db.socialIdentity.count({ where: { username: "ada_new_name" } })).toBe(0); // rolled back
  });

  it("lets only one of two simultaneous claims win", async () => {
    await giftTo("ada_lovelace", 50_000);

    const results = await Promise.allSettled([
      claimTelegramIdentity(db, userA, ada),
      claimTelegramIdentity(db, userB, ada),
    ]);

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(rejected.reason).toBeInstanceOf(IdentityError);

    const stored = await db.socialIdentity.findFirstOrThrow();
    expect([userA, userB]).toContain(stored.userId);
  });

  it("lists a user's identities with a combined balance, and nobody else's", async () => {
    await giftTo("ada_lovelace", 50_000);
    await giftTo("ada_second", 20_000);
    await claimTelegramIdentity(db, userA, ada);
    await claimTelegramIdentity(db, userA, { id: "777001", username: "ada_second" });
    await giftTo("someone_else", 99_000);

    const result = await listIdentities(db, userA);

    expect(result.identities.map((i) => i.username)).toEqual(["ada_lovelace", "ada_second"]);
    expect(result.totalKobo).toBe(70_000);
    expect((await listIdentities(db, userB)).identities).toEqual([]);
  });
});
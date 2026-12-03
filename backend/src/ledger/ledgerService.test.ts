import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import type { Db } from "../db/client.js";
import { createTestDb, createIdentity, hasTestDb, resetDb } from "../test/db.js";
import { InsufficientBalanceError, postCredit, postDebit, verifyIdentityLedger } from "./ledgerService.js";

describe.skipIf(!hasTestDb)("ledger service", () => {
  let db: Db;
  let identityId: string;

  beforeAll(() => {
    db = createTestDb();
  });

  beforeEach(async () => {
    await resetDb(db);
    identityId = (await createIdentity(db)).id;
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  const credit = (amountKobo: number, key: string) =>
    db.$transaction((tx) =>
      postCredit(tx, { identityId, amountKobo, type: "GIFT_CREDIT", refId: "gift_1", idempotencyKey: key })
    );

  const debit = (amountKobo: number, key: string) =>
    db.$transaction((tx) =>
      postDebit(tx, { identityId, amountKobo, type: "WITHDRAWAL_DEBIT", refId: "wd_1", idempotencyKey: key })
    );

  it("credits the balance and records a ledger entry", async () => {
    const result = await credit(10_000, "gift:1:credit");

    expect(result).toEqual({ applied: true, balanceKobo: 10_000 });

    const entries = await db.ledgerEntry.findMany({ where: { identityId } });
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ amountKobo: 10_000, balanceAfterKobo: 10_000, type: "GIFT_CREDIT" });
  });

  it("applies a credit only once when the same key is sent twice in a row", async () => {
    await credit(10_000, "gift:1:credit");
    const second = await credit(10_000, "gift:1:credit");

    expect(second.applied).toBe(false);
    expect(second.balanceKobo).toBe(10_000);
    expect(await db.ledgerEntry.count()).toBe(1);
  });

  it("applies a credit only once when the same key arrives at the same moment", async () => {
    const results = await Promise.all([credit(10_000, "gift:1:credit"), credit(10_000, "gift:1:credit")]);

    // Both callers get a normal answer; exactly one of them did the work
    expect(results.filter((r) => r.applied)).toHaveLength(1);
    expect(results.map((r) => r.balanceKobo)).toEqual([10_000, 10_000]);

    const identity = await db.socialIdentity.findUniqueOrThrow({ where: { id: identityId } });
    expect(identity.balanceKobo).toBe(10_000);
    expect(await db.ledgerEntry.count()).toBe(1);
  });

  it("debits the balance and records a negative entry", async () => {
    await credit(10_000, "gift:1:credit");
    const result = await debit(4_000, "wd:1:debit");

    expect(result).toEqual({ applied: true, balanceKobo: 6_000 });

    const entry = await db.ledgerEntry.findUniqueOrThrow({ where: { idempotencyKey: "wd:1:debit" } });
    expect(entry).toMatchObject({ amountKobo: -4_000, balanceAfterKobo: 6_000, type: "WITHDRAWAL_DEBIT" });
  });

  it("refuses to debit more than the balance and changes nothing", async () => {
    await credit(10_000, "gift:1:credit");

    await expect(debit(10_001, "wd:1:debit")).rejects.toBeInstanceOf(InsufficientBalanceError);

    const identity = await db.socialIdentity.findUniqueOrThrow({ where: { id: identityId } });
    expect(identity.balanceKobo).toBe(10_000);
    expect(await db.ledgerEntry.count()).toBe(1);
  });

  it("lets only one of two simultaneous debits succeed when the balance covers one", async () => {
    await credit(10_000, "gift:1:credit");

    const results = await Promise.allSettled([debit(10_000, "wd:a:debit"), debit(10_000, "wd:b:debit")]);

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.filter((r) => r.status === "rejected");
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(InsufficientBalanceError);

    const identity = await db.socialIdentity.findUniqueOrThrow({ where: { id: identityId } });
    expect(identity.balanceKobo).toBe(0);
    expect(await db.ledgerEntry.count({ where: { type: "WITHDRAWAL_DEBIT" } })).toBe(1);
  });

  it("does not debit twice when the same key is sent again", async () => {
    await credit(10_000, "gift:1:credit");
    await debit(4_000, "wd:1:debit");
    const again = await debit(4_000, "wd:1:debit");

    expect(again.applied).toBe(false);
    expect(again.balanceKobo).toBe(6_000);
  });

  it("does not debit twice when the same key arrives at the same moment", async () => {
    await credit(10_000, "gift:1:credit");

    const results = await Promise.all([debit(4_000, "wd:1:debit"), debit(4_000, "wd:1:debit")]);

    expect(results.filter((r) => r.applied)).toHaveLength(1);

    const identity = await db.socialIdentity.findUniqueOrThrow({ where: { id: identityId } });
    expect(identity.balanceKobo).toBe(6_000);
  });

  it("restores the balance with a refund entry", async () => {
    await credit(10_000, "gift:1:credit");
    await debit(4_000, "wd:1:debit");

    const refund = await db.$transaction((tx) =>
      postCredit(tx, {
        identityId,
        amountKobo: 4_000,
        type: "WITHDRAWAL_REFUND",
        refId: "wd_1",
        idempotencyKey: "wd:1:refund",
      })
    );

    expect(refund.balanceKobo).toBe(10_000);
  });

  it.each([0, -5, 1.5, Number.NaN])("rejects the invalid amount %s", async (amount) => {
    await expect(credit(amount, `bad:${amount}`)).rejects.toThrow("INVALID_AMOUNT");
    await expect(debit(amount, `bad:${amount}:d`)).rejects.toThrow("INVALID_AMOUNT");
  });

  it("rolls back a posting when the surrounding transaction fails", async () => {
    await expect(
      db.$transaction(async (tx) => {
        await postCredit(tx, {
          identityId,
          amountKobo: 10_000,
          type: "GIFT_CREDIT",
          refId: "gift_1",
          idempotencyKey: "gift:1:credit",
        });
        throw new Error("boom");
      })
    ).rejects.toThrow("boom");

    const identity = await db.socialIdentity.findUniqueOrThrow({ where: { id: identityId } });
    expect(identity.balanceKobo).toBe(0);
    expect(await db.ledgerEntry.count()).toBe(0);
  });

  it("keeps the stored balance equal to the sum of the ledger after many operations", async () => {
    await credit(10_000, "gift:1:credit");
    await credit(2_500, "gift:2:credit");
    await debit(3_000, "wd:1:debit");
    await credit(500, "wd:1:refund");

    const check = await verifyIdentityLedger(db, identityId);
    expect(check).toEqual({ balanceKobo: 10_000, ledgerSumKobo: 10_000, consistent: true });
  });
});
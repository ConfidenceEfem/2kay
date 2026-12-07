import { describe, it, expect, vi, beforeAll, beforeEach, afterAll, afterEach } from "vitest";
import type { Db } from "../db/client.js";
import { createVerifiedUser, gatewayError, payoutKora, withdrawalInput } from "../test/fixtures.js";
import { koraRouter, ok } from "../test/koraHttp.js";
import { createTestDb, hasTestDb, resetDb } from "../test/db.js";
import { reconcileWithdrawals, startReconciler } from "./reconcile.js";
import { requestWithdrawal } from "./withdrawalService.js";

const MINUTE = 60_000;

describe.skipIf(!hasTestDb)("reconcileWithdrawals", () => {
  let db: Db;
  let userId: string;
  let identityId: string;

  beforeAll(() => {
    db = createTestDb();
  });

  beforeEach(async () => {
    await resetDb(db);
    vi.spyOn(console, "error").mockImplementation(() => {});
    ({ userId, identityId } = await createVerifiedUser(db)); // 10 tokens
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  // Two open withdrawals whose payout answers were lost (5 tokens each: the whole balance)
  async function twoOpenWithdrawals() {
    const { kora } = payoutKora({ disburse: gatewayError });
    for (let i = 0; i < 2; i++) {
      await requestWithdrawal(db, { kora }, { id: userId }, withdrawalInput(identityId));
    }
    return db.withdrawal.findMany({ orderBy: { createdAt: "asc" } });
  }

  const makeOld = (minutes: number) =>
    db.withdrawal.updateMany({ data: { createdAt: new Date(Date.now() - minutes * MINUTE) } });

  const balance = async () => (await db.socialIdentity.findUniqueOrThrow({ where: { id: identityId } })).balanceKobo;

  it("settles each open withdrawal on Kora's answer", async () => {
    const [first, second] = await twoOpenWithdrawals();
    await makeOld(10);
    const { kora } = koraRouter({
      [`GET /transactions/${first!.payoutReference}`]: () => ({ status: 200, body: ok({ status: "success" }) }),
      [`GET /transactions/${second!.payoutReference}`]: () => ({ status: 200, body: ok({ status: "failed" }) }),
    });

    const result = await reconcileWithdrawals(db, kora, { staleAfterMs: 60 * MINUTE });

    expect(result).toEqual({ checked: 2, paid: 1, refunded: 1, flagged: 0 });
    expect(await balance()).toBe(50_000); // one payout went out, the other was refunded
  });

  it("leaves very new withdrawals alone, since their payout may still be in flight", async () => {
    await twoOpenWithdrawals();
    const { kora, fetchMock } = payoutKora({ verify: { status: 200, body: ok({ status: "failed" }) } });

    const result = await reconcileWithdrawals(db, kora, { staleAfterMs: 60 * MINUTE });

    expect(result.checked).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await balance()).toBe(0);
  });

  it("flags withdrawals that stay unresolved for too long", async () => {
    await twoOpenWithdrawals();
    await makeOld(120);
    await db.withdrawal.updateMany({ data: { updatedAt: new Date(Date.now() - 120 * MINUTE) } });
    const { kora } = payoutKora({ verify: { status: 200, body: ok({ status: "processing" }) } });

    const result = await reconcileWithdrawals(db, kora, { staleAfterMs: 60 * MINUTE });

    expect(result).toMatchObject({ checked: 2, paid: 0, refunded: 0, flagged: 2 });
    expect(await db.withdrawal.count({ where: { status: "NEEDS_REVIEW" } })).toBe(2);
    expect(await balance()).toBe(0); // still held
  });

  it("carries on, and refunds nothing, when Kora cannot answer", async () => {
    await twoOpenWithdrawals();
    await makeOld(10);
    const { kora } = payoutKora({ verify: gatewayError });

    const result = await reconcileWithdrawals(db, kora, { staleAfterMs: 60 * MINUTE });

    expect(result).toEqual({ checked: 2, paid: 0, refunded: 0, flagged: 0 });
    expect(await balance()).toBe(0);
  });

  it("does not look at withdrawals that are already settled", async () => {
    await twoOpenWithdrawals();
    await makeOld(10);
    const { kora } = payoutKora({ verify: { status: 200, body: ok({ status: "success" }) } });

    await reconcileWithdrawals(db, kora, { staleAfterMs: 60 * MINUTE });
    const second = await reconcileWithdrawals(db, kora, { staleAfterMs: 60 * MINUTE });

    expect(second.checked).toBe(0);
  });
});

describe("startReconciler", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("runs the job on every tick until stopped", async () => {
    vi.useFakeTimers();
    const run = vi.fn(async () => {});

    const stop = startReconciler(run, 1_000);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(run).toHaveBeenCalledTimes(3);

    stop();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(run).toHaveBeenCalledTimes(3);
  });

  it("never starts a run while the previous one is still going", async () => {
    vi.useFakeTimers();
    let finish: () => void = () => {};
    const run = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));

    const stop = startReconciler(run, 1_000);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(run).toHaveBeenCalledTimes(1);

    finish();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(run).toHaveBeenCalledTimes(2);
    stop();
  });

  it("logs a failed run and keeps going", async () => {
    vi.useFakeTimers();
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const run = vi.fn().mockRejectedValueOnce(new Error("boom")).mockResolvedValue(undefined);

    const stop = startReconciler(run, 1_000);
    await vi.advanceTimersByTimeAsync(2_000);

    expect(run).toHaveBeenCalledTimes(2);
    expect(logged).toHaveBeenCalled();
    stop();
  });
});
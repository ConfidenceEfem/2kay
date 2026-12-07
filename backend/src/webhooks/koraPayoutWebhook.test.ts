import { describe, it, expect, vi, beforeAll, beforeEach, afterAll, afterEach } from "vitest";
import request from "supertest";
import { createApp } from "../app.js";
import type { Db } from "../db/client.js";
import { computeKoraSignature } from "../kora/webhookSignature.js";
import { createVerifiedUser, gatewayError, payoutKora, withdrawalInput } from "../test/fixtures.js";
import { ok } from "../test/koraHttp.js";
import type { Reply } from "../test/koraHttp.js";
import { createTestDb, hasTestDb, resetDb } from "../test/db.js";
import { requestWithdrawal } from "../withdrawals/withdrawalService.js";

const SECRET = "sk_test_webhook_secret";

describe.skipIf(!hasTestDb)("payout webhooks", () => {
  let db: Db;
  let userId: string;
  let identityId: string;
  let reference: string;

  beforeAll(() => {
    db = createTestDb();
  });

  beforeEach(async () => {
    await resetDb(db);
    vi.spyOn(console, "error").mockImplementation(() => {});
    ({ userId, identityId } = await createVerifiedUser(db)); // 10 tokens

    // A withdrawal whose payout answer was lost: money held, still open
    await requestWithdrawal(db, { kora: payoutKora({ disburse: gatewayError }).kora }, { id: userId }, withdrawalInput(identityId));
    reference = (await db.withdrawal.findFirstOrThrow()).payoutReference;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  const balance = async () => (await db.socialIdentity.findUniqueOrThrow({ where: { id: identityId } })).balanceKobo;
  const status = async () => (await db.withdrawal.findFirstOrThrow()).status;

  const send = (event: string, verify: Reply, overrides: { reference?: string; signature?: string } = {}) => {
    const app = createApp({ db, kora: payoutKora({ verify }).kora, koraSecretKey: SECRET });
    const data = { reference: overrides.reference ?? reference, amount: 500, currency: "NGN", fee: 10 };

    return request(app)
      .post("/webhooks/kora")
      .set("x-korapay-signature", overrides.signature ?? computeKoraSignature(data, SECRET))
      .send({ event, data });
  };

  const kora = (kind: string): Reply => ({ status: 200, body: ok({ status: kind }) });

  it("marks the withdrawal paid when the payout succeeded", async () => {
    const response = await send("transfer.success", kora("success"));

    expect(response.status).toBe(200);
    expect(response.body.outcome).toBe("withdrawal_paid");
    expect(await status()).toBe("PAID");
    expect(await balance()).toBe(50_000);
  });

  it("refunds exactly once when the payout failed", async () => {
    const first = await send("transfer.failed", kora("failed"));
    const second = await send("transfer.failed", kora("failed"));

    expect(first.body.outcome).toBe("withdrawal_refunded");
    expect(second.body.outcome).toBe("already_settled");
    expect(await status()).toBe("FAILED");
    expect(await balance()).toBe(100_000);
  });

  it("follows Kora's answer, not the event name", async () => {
    // The event claims success, but asking Kora says the payout failed
    const response = await send("transfer.success", kora("failed"));

    expect(response.body.outcome).toBe("withdrawal_refunded");
    expect(await balance()).toBe(100_000);
  });

  it("asks Kora to retry later when the payout is still processing", async () => {
    const response = await send("transfer.success", kora("processing"));

    expect(response.status).toBe(503);
    expect(await status()).toBe("PROCESSING");
    expect(await balance()).toBe(50_000);
  });

  it("asks Kora to retry later when Kora cannot be asked", async () => {
    const response = await send("transfer.failed", gatewayError);

    expect(response.status).toBe(503);
    expect(await balance()).toBe(50_000);
  });

  it("ignores a reference that is not a withdrawal", async () => {
    const response = await send("transfer.success", kora("success"), { reference: "something_else" });

    expect(response.status).toBe(200);
    expect(response.body.outcome).toBe("ignored");
  });

  it("rejects a payout webhook with a bad signature, and changes nothing", async () => {
    const response = await send("transfer.failed", kora("failed"), { signature: "0".repeat(64) });

    expect(response.status).toBe(401);
    expect(await status()).toBe("PROCESSING");
    expect(await balance()).toBe(50_000);
  });
});
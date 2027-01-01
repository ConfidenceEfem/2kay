import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from "vitest";
import request from "supertest";
import { createApp } from "../app.js";
import type { Db } from "../db/client.js";
import { createGift } from "../gifts/giftService.js";
import type { Collections } from "../payments/collections.js";
import { createTestDb, hasTestDb, resetDb } from "../test/db.js";
import { createVerifiedUser, payoutKora, withdrawalInput } from "../test/fixtures.js";
import { requestWithdrawal } from "../withdrawals/withdrawalService.js";
import type { Payouts } from "../payments/payouts.js";
import { verifyFlutterwaveHash } from "./flutterwaveWebhookRoute.js";

const HASH = "a-long-shared-secret-hash";
const jwt = { secret: "s".repeat(32), expiresInSeconds: 60 };

describe("verifyFlutterwaveHash", () => {
  it("accepts only the exact secret hash", () => {
    expect(verifyFlutterwaveHash(HASH, HASH)).toBe(true);
    expect(verifyFlutterwaveHash("wrong", HASH)).toBe(false);
    expect(verifyFlutterwaveHash(`${HASH}x`, HASH)).toBe(false);
    expect(verifyFlutterwaveHash(undefined, HASH)).toBe(false);
    expect(verifyFlutterwaveHash("", HASH)).toBe(false);
  });
});

describe.skipIf(!hasTestDb)("POST /webhooks/flutterwave", () => {
  let db: Db;
  let reference: string;
  let verify: ReturnType<typeof vi.fn>;
  let app: ReturnType<typeof createApp>;

  beforeAll(() => {
    db = createTestDb();
  });
  beforeEach(async () => {
    await resetDb(db);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const gift = await createGift(db, { id: null, email: "sender@example.com" }, { platform: "TELEGRAM", username: "ada_lovelace", tokens: 5, paymentCurrency: "NGN" });
    reference = gift.koraReference;
    verify = vi.fn().mockResolvedValue({ status: "success", amount: 500, currency: "NGN" });
    const collections: Collections = { name: "flutterwave", initializeCheckout: vi.fn(), verifyCharge: verify as never };
    app = createApp({ db, jwt, kora: payoutKora().kora, collections, flutterwaveSecretHash: HASH, frontendUrl: "https://app", backendUrl: "https://api" });
  });
  afterAll(async () => {
    await db.$disconnect();
  });

  const send = (body: unknown, hash: string | null = HASH) => {
    const r = request(app).post("/webhooks/flutterwave");
    return (hash ? r.set("verif-hash", hash) : r).send(body as object);
  };
  const paid = { event: "charge.completed", data: { tx_ref: "", status: "successful" } };
  const status = async () => (await db.gift.findFirstOrThrow()).status;

  it("rejects a wrong or missing hash and credits nothing", async () => {
    expect((await send({ ...paid, data: { ...paid.data, tx_ref: reference } }, "nope")).status).toBe(401);
    expect((await send({ ...paid, data: { ...paid.data, tx_ref: reference } }, null)).status).toBe(401);
    expect(verify).not.toHaveBeenCalled();
    expect(await status()).toBe("PENDING");
  });

  it("credits the gift once Flutterwave itself confirms the payment", async () => {
    const res = await send({ ...paid, data: { ...paid.data, tx_ref: reference } });
    expect(res.status).toBe(200);
    expect(res.body.outcome).toBe("funded");
    expect(verify).toHaveBeenCalledWith(reference);
    expect(await status()).toBe("FUNDED");
    expect((await send({ ...paid, data: { ...paid.data, tx_ref: reference } })).body.outcome).toBe("already_funded");
  });

  it("does not credit when the confirmation says it is not paid", async () => {
    verify.mockResolvedValue({ status: "pending", amount: 0, currency: "" });
    const res = await send({ ...paid, data: { ...paid.data, tx_ref: reference } });
    expect(res.status).toBe(503);
    expect(await status()).toBe("PENDING");
  });

  it("does not credit the wrong amount", async () => {
    verify.mockResolvedValue({ status: "success", amount: 1, currency: "NGN" });
    expect((await send({ ...paid, data: { ...paid.data, tx_ref: reference } })).body.outcome).toBe("needs_review");
    expect(await status()).toBe("PENDING");
  });

  it("ignores failed attempts, other events and unknown references", async () => {
    expect((await send({ event: "charge.completed", data: { tx_ref: reference, status: "failed" } })).body.outcome).toBe("ignored");
    expect((await send({ event: "transfer.completed", data: { tx_ref: reference, status: "successful" } })).body.outcome).toBe("ignored");
    expect((await send({ ...paid, data: { ...paid.data, tx_ref: "nobody" } })).body.outcome).toBe("ignored");
    expect(verify).not.toHaveBeenCalled();
    expect(await status()).toBe("PENDING");
  });

  describe("payout events", () => {
    it("settles a withdrawal only on what Flutterwave itself says", async () => {
      const { userId, identityId } = await createVerifiedUser(db, { username: "payout_person" });
      const w = await requestWithdrawal(db, { kora: payoutKora().kora }, { id: userId }, withdrawalInput(identityId));
      const payoutReference = (await db.withdrawal.findUniqueOrThrow({ where: { id: w.id } })).payoutReference;
      const payouts = { name: "flutterwave", submit: vi.fn(), verify: vi.fn().mockResolvedValue("success") } as unknown as Payouts;
      const collections: Collections = { name: "flutterwave", initializeCheckout: vi.fn(), verifyCharge: verify as never };
      const app2 = createApp({ db, jwt, kora: payoutKora().kora, collections, payouts, flutterwaveSecretHash: HASH, frontendUrl: "https://app", backendUrl: "https://api" });
      const event = { event: "transfer.completed", data: { reference: payoutReference, status: "SUCCESSFUL" } };

      expect((await request(app2).post("/webhooks/flutterwave").set("verif-hash", "nope").send(event)).status).toBe(401);
      expect((await db.withdrawal.findUniqueOrThrow({ where: { id: w.id } })).status).toBe("PROCESSING");

      const res = await request(app2).post("/webhooks/flutterwave").set("verif-hash", HASH).send(event);
      expect(res.body.outcome).toBe("paid");
      expect(payouts.verify).toHaveBeenCalledWith(payoutReference);
      expect((await db.withdrawal.findUniqueOrThrow({ where: { id: w.id } })).status).toBe("PAID");
    });
  });
});
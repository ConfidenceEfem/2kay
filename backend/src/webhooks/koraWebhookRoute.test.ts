import { describe, it, expect, vi, beforeAll, beforeEach, afterAll, afterEach } from "vitest";
import request from "supertest";
import { createApp } from "../app.js";
import type { Db } from "../db/client.js";
import { createGift } from "../gifts/giftService.js";
import { KoraApiError } from "../kora/koraClient.js";
import type { KoraClient } from "../kora/koraClient.js";
import { computeKoraSignature } from "../kora/webhookSignature.js";
import { createTestDb, hasTestDb, resetDb } from "../test/db.js";

const SECRET = "sk_test_webhook_secret";

type ChargeAnswer = { status: string; amount: number; currency: string };

function fakeKora(answer: () => Promise<ChargeAnswer>) {
  return { get: vi.fn(answer) } as unknown as KoraClient & { get: ReturnType<typeof vi.fn> };
}

describe.skipIf(!hasTestDb)("POST /webhooks/kora", () => {
  let db: Db;
  let senderId: string;

  beforeAll(() => {
    db = createTestDb();
  });

  beforeEach(async () => {
    await resetDb(db);
    const user = await db.user.create({ data: { email: "sender@example.com", passwordHash: "x" } });
    senderId = user.id;
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  // A gift of 5 tokens = 500 naira = 50,000 kobo
  const newGift = (paymentCurrency = "USD") =>
    createGift(db, { id: senderId, email: "sender@example.com" }, {
      platform: "TELEGRAM",
      username: "ada_lovelace",
      tokens: 5,
      paymentCurrency,
    });

  const appWith = (kora: KoraClient) => createApp({ db, kora, koraSecretKey: SECRET });

  const successBody = (reference: string, extra: Record<string, unknown> = {}) => ({
    event: "charge.success",
    data: { reference, amount: 500, currency: "NGN", status: "success", fee: 0, ...extra },
  });

  const send = (app: ReturnType<typeof createApp>, body: { event: string; data: unknown }, signature?: string) =>
    request(app)
      .post("/webhooks/kora")
      .set("x-korapay-signature", signature ?? computeKoraSignature(body.data, SECRET))
      .send(body);

  const balance = async () =>
    (await db.socialIdentity.findUniqueOrThrow({ where: { platform_username: { platform: "TELEGRAM", username: "ada_lovelace" } } }))
      .balanceKobo;

  describe("signature", () => {
    it("rejects a wrong signature and does nothing", async () => {
      const gift = await newGift();
      const kora = fakeKora(async () => ({ status: "success", amount: 500, currency: "NGN" }));

      const response = await send(appWith(kora), successBody(gift.koraReference), "0".repeat(64));

      expect(response.status).toBe(401);
      expect(kora.get).not.toHaveBeenCalled();
      expect(await balance()).toBe(0);
    });

    it("rejects a request with no signature", async () => {
      const gift = await newGift();
      const kora = fakeKora(async () => ({ status: "success", amount: 500, currency: "NGN" }));

      const response = await request(appWith(kora)).post("/webhooks/kora").send(successBody(gift.koraReference));

      expect(response.status).toBe(401);
      expect(await balance()).toBe(0);
    });

    it("rejects a body that was changed after it was signed", async () => {
      const gift = await newGift();
      const kora = fakeKora(async () => ({ status: "success", amount: 500, currency: "NGN" }));
      const signed = successBody(gift.koraReference);
      const signature = computeKoraSignature(signed.data, SECRET);

      const tampered = successBody(gift.koraReference, { amount: 99_999 });
      const response = await send(appWith(kora), tampered, signature);

      expect(response.status).toBe(401);
      expect(await balance()).toBe(0);
    });
  });

  describe("funding", () => {
    it("funds a naira gift and records what was paid", async () => {
      const gift = await newGift("NGN");
      const kora = fakeKora(async () => ({ status: "success", amount: 500, currency: "NGN" }));

      const response = await send(appWith(kora), successBody(gift.koraReference));

      expect(response.status).toBe(200);
      expect(response.body.outcome).toBe("funded");
      expect(await balance()).toBe(50_000);

      const stored = await db.gift.findUniqueOrThrow({ where: { id: gift.id } });
      expect(stored.status).toBe("FUNDED");
      expect(stored.paymentAmount).toBe(50_000);
    });

    it("funds a foreign-currency gift and records the amount and rate when Kora reports the sender's currency", async () => {
      const gift = await newGift("USD");
      const kora = fakeKora(async () => ({ status: "success", amount: 25, currency: "USD" }));

      const response = await send(appWith(kora), successBody(gift.koraReference, { amount: 25, currency: "USD" }));

      expect(response.body.outcome).toBe("funded");
      expect(await balance()).toBe(50_000);

      const stored = await db.gift.findUniqueOrThrow({ where: { id: gift.id } });
      expect(stored.paymentAmount).toBe(2_500);
      expect(stored.fxRate).toBeCloseTo(20); // 500 naira / 25 dollars
    });

    it("funds a foreign-currency gift when Kora reports the naira value we collect", async () => {
      const gift = await newGift("USD");
      const kora = fakeKora(async () => ({ status: "success", amount: 500, currency: "NGN" }));

      const response = await send(appWith(kora), successBody(gift.koraReference));

      expect(response.body.outcome).toBe("funded");
      expect(await balance()).toBe(50_000);
      expect((await db.gift.findUniqueOrThrow({ where: { id: gift.id } })).paymentAmount).toBeNull();
    });

    it("credits only once when Kora sends the same webhook twice", async () => {
      const gift = await newGift("NGN");
      const kora = fakeKora(async () => ({ status: "success", amount: 500, currency: "NGN" }));
      const app = appWith(kora);

      const first = await send(app, successBody(gift.koraReference));
      const second = await send(app, successBody(gift.koraReference));

      expect(first.body.outcome).toBe("funded");
      expect(second.status).toBe(200);
      expect(second.body.outcome).toBe("already_funded");
      expect(await balance()).toBe(50_000);
      expect(kora.get).toHaveBeenCalledTimes(1); // the repeat never needed to ask Kora
    });

    it("credits only once when the same webhook arrives at the same moment", async () => {
      const gift = await newGift("NGN");
      const kora = fakeKora(async () => ({ status: "success", amount: 500, currency: "NGN" }));
      const app = appWith(kora);

      const responses = await Promise.all([
        send(app, successBody(gift.koraReference)),
        send(app, successBody(gift.koraReference)),
      ]);

      expect(responses.every((r) => r.status === 200)).toBe(true);
      expect(responses.filter((r) => r.body.outcome === "funded")).toHaveLength(1);
      expect(await balance()).toBe(50_000);
      expect(await db.ledgerEntry.count()).toBe(1);
    });
  });

  describe("things that must not credit anyone", () => {
    it("ignores a reference we have never seen, without calling Kora", async () => {
      const kora = fakeKora(async () => ({ status: "success", amount: 500, currency: "NGN" }));

      const response = await send(appWith(kora), successBody("2kay_gift_unknown"));

      expect(response.status).toBe(200);
      expect(response.body.outcome).toBe("ignored");
      expect(kora.get).not.toHaveBeenCalled();
    });

    it("does not credit when the amount Kora reports differs from the gift", async () => {
      const gift = await newGift("NGN");
      const kora = fakeKora(async () => ({ status: "success", amount: 400, currency: "NGN" }));

      const response = await send(appWith(kora), successBody(gift.koraReference));

      expect(response.status).toBe(200);
      expect(response.body.outcome).toBe("needs_review");
      expect(await balance()).toBe(0);
      expect((await db.gift.findUniqueOrThrow({ where: { id: gift.id } })).status).toBe("PENDING");
    });

    it("does not credit when Kora reports an unexpected currency", async () => {
      const gift = await newGift("USD");
      const kora = fakeKora(async () => ({ status: "success", amount: 500, currency: "GHS" }));

      const response = await send(appWith(kora), successBody(gift.koraReference));

      expect(response.body.outcome).toBe("needs_review");
      expect(await balance()).toBe(0);
    });

    it("does not credit when the signed webhook says success but Kora says the charge failed", async () => {
      const gift = await newGift("NGN");
      const kora = fakeKora(async () => ({ status: "failed", amount: 500, currency: "NGN" }));

      const response = await send(appWith(kora), successBody(gift.koraReference));

      expect(response.body.outcome).toBe("needs_review");
      expect(await balance()).toBe(0);
    });

    it("asks Kora to retry later when the charge is still processing", async () => {
      const gift = await newGift("NGN");
      const kora = fakeKora(async () => ({ status: "processing", amount: 500, currency: "NGN" }));

      const response = await send(appWith(kora), successBody(gift.koraReference));

      expect(response.status).toBe(503);
      expect(await balance()).toBe(0);
    });

    it("returns 500, so Kora retries, when Kora cannot be reached", async () => {
      const gift = await newGift("NGN");
      const kora = fakeKora(async () => {
        throw new KoraApiError("Could not reach Kora", 0);
      });

      const response = await send(appWith(kora), successBody(gift.koraReference));

      expect(response.status).toBe(500);
      expect(await balance()).toBe(0);
    });
  });

  describe("charge.failed", () => {
    it("marks the gift failed without crediting anyone", async () => {
      const gift = await newGift("NGN");
      const kora = fakeKora(async () => ({ status: "failed", amount: 500, currency: "NGN" }));

      const response = await send(appWith(kora), {
        event: "charge.failed",
        data: { reference: gift.koraReference, status: "failed" },
      });

      expect(response.body.outcome).toBe("gift_failed");
      expect((await db.gift.findUniqueOrThrow({ where: { id: gift.id } })).status).toBe("FAILED");
      expect(await balance()).toBe(0);
    });
  });

  it("answers 200 and ignores events we don't use", async () => {
    const kora = fakeKora(async () => ({ status: "success", amount: 500, currency: "NGN" }));

    const response = await send(appWith(kora), { event: "refund.success", data: { reference: "x" } });

    expect(response.status).toBe(200);
    expect(response.body.outcome).toBe("ignored");
  });
});
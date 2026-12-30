import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from "vitest";
import type { Db } from "../db/client.js";
import { KoraApiError } from "../kora/koraClient.js";
import type { KoraClient } from "../kora/koraClient.js";
import { createTestDb, hasTestDb, resetDb } from "../test/db.js";
import { koraCollections } from "../payments/koraCollections.js";
import { startGiftCheckout } from "./giftCheckout.js";

const input = { platform: "TELEGRAM", username: "ada_lovelace", tokens: 5, paymentCurrency: "USD" };
const urls = {
  redirectUrl: "https://app.example.com/gift/complete",
  notificationUrl: "https://api.example.com/webhooks/kora",
};

function fakeKora(post: (path: string, body: unknown) => Promise<unknown>) {
  return { post: vi.fn(post) } as unknown as KoraClient & { post: ReturnType<typeof vi.fn> };
}

describe.skipIf(!hasTestDb)("startGiftCheckout", () => {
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

  it("saves a pending gift and returns the Kora checkout link", async () => {
    const kora = fakeKora(async (_path, body) => ({
      reference: (body as { reference: string }).reference,
      checkout_url: "https://checkout.korapay.com/abc/pay",
    }));

    const result = await startGiftCheckout(db, koraCollections(kora), sender, input, urls);

    expect(result.checkoutUrl).toBe("https://checkout.korapay.com/abc/pay");
    expect(result.gift.status).toBe("PENDING");

    // Kora was asked to charge exactly this gift, using its own reference
    const [path, body] = kora.post.mock.calls[0]!;
    expect(path).toBe("/charges/initialize");
    expect(body).toMatchObject({
      reference: result.gift.koraReference,
      amount: 500,
      payment_currency: "USD",
      customer: { email: "sender@example.com" },
    });
  });

  it("does not credit anyone just because a checkout link was created", async () => {
    const kora = fakeKora(async () => ({ checkout_url: "https://checkout.korapay.com/abc/pay" }));

    await startGiftCheckout(db, koraCollections(kora), sender, input, urls);

    expect(await db.ledgerEntry.count()).toBe(0);
  });

  it("marks the gift failed and rethrows when Kora refuses", async () => {
    const kora = fakeKora(async () => {
      throw new KoraApiError("Currency not supported", 400);
    });

    await expect(startGiftCheckout(db, koraCollections(kora), sender, input, urls)).rejects.toMatchObject({
      message: "Currency not supported",
    });

    const gifts = await db.gift.findMany();
    expect(gifts).toHaveLength(1);
    expect(gifts[0]!.status).toBe("FAILED");
  });

  it("does not call Kora or save anything for invalid input", async () => {
    const kora = fakeKora(async () => ({ checkout_url: "x" }));

    await expect(startGiftCheckout(db, koraCollections(kora), sender, { ...input, tokens: 0 }, urls)).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });

    expect(kora.post).not.toHaveBeenCalled();
    expect(await db.gift.count()).toBe(0);
  });
});
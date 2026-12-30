import { describe, it, expect, vi } from "vitest";
import type { KoraClient } from "../kora/koraClient.js";
import { koraCollections } from "./koraCollections.js";

const fakeKora = (get: unknown, post: unknown = {}) =>
  ({ get: vi.fn().mockResolvedValue(get), post: vi.fn().mockResolvedValue(post) }) as unknown as KoraClient & {
    get: ReturnType<typeof vi.fn>;
    post: ReturnType<typeof vi.fn>;
  };

describe("koraCollections", () => {
  it.each([
    ["success", "success"],
    ["failed", "failed"],
    ["processing", "pending"],
    ["pending", "pending"],
    ["something_new", "pending"],
  ])("maps Kora's %s to %s", async (koraStatus, expected) => {
    const c = koraCollections(fakeKora({ status: koraStatus, amount: 500, currency: "NGN" }));
    expect(await c.verifyCharge("ref")).toEqual({ status: expected, amount: 500, currency: "NGN" });
  });

  it("opens a Kora checkout", async () => {
    const kora = fakeKora({}, { checkout_url: "https://checkout.korapay.com/x" });
    const c = koraCollections(kora);
    const out = await c.initializeCheckout({
      reference: "r1", amountKobo: 50_000, paymentCurrency: "NGN", customerEmail: "a@b.co",
      narration: "n", redirectUrl: "https://f/r", notificationUrl: "https://b/w",
    });
    expect(out).toEqual({ checkoutUrl: "https://checkout.korapay.com/x", reference: "r1" });
    expect(c.name).toBe("kora");
  });
});
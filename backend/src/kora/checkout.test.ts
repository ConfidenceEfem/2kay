import { describe, it, expect, vi } from "vitest";
import { initializeCheckout } from "./checkout.js";
import type { CheckoutParams } from "./checkout.js";
import { KoraApiError, createKoraClient } from "./koraClient.js";

const BASE = "https://kora.example.com";

type FetchArgs = [string | URL | Request, RequestInit?];

function fakeFetch(status: number, body: unknown) {
  return vi.fn(async (..._args: FetchArgs) => new Response(JSON.stringify(body), { status }));
}

function clientWith(fetchMock: ReturnType<typeof fakeFetch>) {
  return createKoraClient({ secretKey: "sk_test_x", baseUrl: BASE, fetchImpl: fetchMock as unknown as typeof fetch });
}

const params: CheckoutParams = {
  reference: "2kay_gift_abc",
  amountKobo: 50_000,
  paymentCurrency: "USD",
  customerEmail: "sender@example.com",
  narration: "2kay gift: 5 tokens",
  redirectUrl: "https://app.example.com/gift/complete",
  notificationUrl: "https://api.example.com/webhooks/kora",
};

const success = {
  status: true,
  message: "Charge created successfully",
  data: { reference: "2kay_gift_abc", checkout_url: "https://checkout.korapay.com/abc/pay" },
};

function sentBody(fetchMock: ReturnType<typeof fakeFetch>) {
  const [url, init] = fetchMock.mock.calls[0]!;
  return { url: String(url), body: JSON.parse((init as RequestInit).body as string) };
}

describe("initializeCheckout", () => {
  it("returns the checkout link and posts to the initialize endpoint", async () => {
    const fetchMock = fakeFetch(200, success);

    const result = await initializeCheckout(clientWith(fetchMock), params);

    expect(result).toEqual({ checkoutUrl: "https://checkout.korapay.com/abc/pay", reference: "2kay_gift_abc" });
    expect(sentBody(fetchMock).url).toBe(`${BASE}/merchant/api/v1/charges/initialize`);
  });

  it("asks Kora to convert from the sender's currency and settle in naira", async () => {
    const fetchMock = fakeFetch(200, success);

    await initializeCheckout(clientWith(fetchMock), params);

    expect(sentBody(fetchMock).body).toMatchObject({
      reference: "2kay_gift_abc",
      amount: 500,
      currency: "NGN",
      payment_currency: "USD",
      settlement_currency: "NGN",
      customer: { email: "sender@example.com" },
      redirect_url: "https://app.example.com/gift/complete",
      notification_url: "https://api.example.com/webhooks/kora",
    });
  });

  it("skips the conversion fields when the sender pays in naira", async () => {
    const fetchMock = fakeFetch(200, success);

    await initializeCheckout(clientWith(fetchMock), { ...params, paymentCurrency: "NGN" });

    const { body } = sentBody(fetchMock);
    expect(body.currency).toBe("NGN");
    expect(body).not.toHaveProperty("payment_currency");
    expect(body).not.toHaveProperty("settlement_currency");
  });

  it("fails if Kora answers without a checkout link", async () => {
    const fetchMock = fakeFetch(200, { status: true, message: "ok", data: { reference: "2kay_gift_abc" } });

    await expect(initializeCheckout(clientWith(fetchMock), params)).rejects.toBeInstanceOf(KoraApiError);
  });

  it("passes Kora's own error through", async () => {
    const fetchMock = fakeFetch(400, { status: false, message: "Currency not supported" });

    await expect(initializeCheckout(clientWith(fetchMock), params)).rejects.toMatchObject({
      status: 400,
      message: "Currency not supported",
    });
  });

  it.each([0, -100, 150, 50.5])("refuses the invalid amount %s without calling Kora", async (amountKobo) => {
    const fetchMock = fakeFetch(200, success);

    await expect(initializeCheckout(clientWith(fetchMock), { ...params, amountKobo })).rejects.toThrow("INVALID_AMOUNT");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
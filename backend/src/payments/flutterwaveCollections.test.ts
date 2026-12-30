import { describe, it, expect, vi } from "vitest";
import { PaymentProviderError } from "./errors.js";
import { createFlutterwaveClient } from "./flutterwaveClient.js";
import { flutterwaveCollections } from "./flutterwaveCollections.js";

const reply = (status: number, body: unknown) => vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status }));
const make = (fetchImpl: ReturnType<typeof vi.fn>) =>
  flutterwaveCollections(createFlutterwaveClient({ secretKey: "FLWSECK_TEST-x", baseUrl: "https://api.flutterwave.com/", fetchImpl: fetchImpl as never }));

const params = {
  reference: "ref_1", amountKobo: 250_000, paymentCurrency: "NGN", customerEmail: "a@b.co",
  narration: "2kay gift: 25 tokens", redirectUrl: "https://app/gift/complete", notificationUrl: "https://api/webhooks/flutterwave",
};

describe("flutterwaveCollections", () => {
  it("opens a checkout in naira with our reference", async () => {
    const f = reply(200, { status: "success", data: { link: "https://checkout.flutterwave.com/v3/hosted/pay/abc" } });
    const out = await make(f).initializeCheckout(params);
    expect(out).toEqual({ checkoutUrl: "https://checkout.flutterwave.com/v3/hosted/pay/abc", reference: "ref_1" });
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe("https://api.flutterwave.com/v3/payments");
    expect(init.headers.Authorization).toBe("Bearer FLWSECK_TEST-x");
    expect(JSON.parse(init.body)).toMatchObject({ tx_ref: "ref_1", amount: 2500, currency: "NGN", redirect_url: "https://app/gift/complete", customer: { email: "a@b.co" } });
  });

  it("refuses other currencies and bad amounts without calling Flutterwave", async () => {
    const f = reply(200, {});
    await expect(make(f).initializeCheckout({ ...params, paymentCurrency: "USD" })).rejects.toBeInstanceOf(PaymentProviderError);
    await expect(make(f).initializeCheckout({ ...params, amountKobo: 150 })).rejects.toThrow("INVALID_AMOUNT");
    expect(f).not.toHaveBeenCalled();
  });

  it("fails when Flutterwave gives no link or an error", async () => {
    await expect(make(reply(200, { status: "success", data: {} })).initializeCheckout(params)).rejects.toMatchObject({ status: 502 });
    await expect(make(reply(401, { status: "error", message: "Invalid authorization key" })).initializeCheckout(params)).rejects.toMatchObject({ status: 401 });
  });

  it("reports a network failure as an uncertain outcome", async () => {
    const f = vi.fn().mockRejectedValue(new Error("down"));
    await expect(make(f).initializeCheckout(params)).rejects.toMatchObject({ status: 0, isOutcomeUncertain: true });
  });

  it.each([
    ["successful", "success"],
    ["failed", "failed"],
    ["pending", "pending"],
  ])("verifies a %s payment as %s", async (status, expected) => {
    const f = reply(200, { status: "success", data: { status, amount: 2500, currency: "NGN", tx_ref: "ref_1" } });
    expect(await make(f).verifyCharge("ref_1")).toEqual({ status: expected, amount: 2500, currency: "NGN" });
    expect(f.mock.calls[0]![0]).toBe("https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref=ref_1");
  });

  it("treats 'no transaction yet' as pending, not as an error", async () => {
    const f = reply(400, { status: "error", message: "No transaction was found for this reference" });
    expect(await make(f).verifyCharge("ref_1")).toEqual({ status: "pending", amount: 0, currency: "" });
  });

  it("does not hide other errors, and rejects an answer about another payment", async () => {
    await expect(make(reply(401, { status: "error", message: "Invalid authorization key" })).verifyCharge("ref_1")).rejects.toMatchObject({ status: 401 });
    const other = reply(200, { status: "success", data: { status: "successful", amount: 1, currency: "NGN", tx_ref: "someone_else" } });
    await expect(make(other).verifyCharge("ref_1")).rejects.toBeInstanceOf(PaymentProviderError);
  });
});
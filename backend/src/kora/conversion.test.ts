import { describe, it, expect } from "vitest";
import { koraReturning, ok, sentRequest } from "../test/koraHttp.js";
import { getConversionQuote, initiateConversion } from "./conversion.js";
import type { ConversionQuote } from "./conversion.js";

const NOW = new Date("2026-12-04T10:00:00Z");

const rateResponse = ok({
  from_currency: "NGN",
  to_currency: "USD",
  from_amount: 50000,
  to_amount: 33.1,
  rate: 0.000662,
  reference: "rate_abc",
  expiry_in_seconds: 60,
});

const quote: ConversionQuote = {
  rateReference: "rate_abc",
  rate: 0.000662,
  toAmount: 33.1,
  expiresAt: new Date(NOW.getTime() + 60_000),
};

describe("getConversionQuote", () => {
  it("asks Kora for a rate from naira and returns what the person would receive", async () => {
    const { kora, fetchMock } = koraReturning(200, rateResponse);

    const result = await getConversionQuote(kora, { toCurrency: "USD", amountKobo: 5_000_000, reference: "wd_1" }, NOW);

    expect(result).toEqual({
      rateReference: "rate_abc",
      rate: 0.000662,
      toAmount: 33.1,
      expiresAt: new Date("2026-12-04T10:01:00Z"),
    });

    const request = sentRequest(fetchMock);
    expect(request.url).toBe("https://kora.example.com/merchant/api/v1/conversions/rates");
    expect(request.body).toEqual({ from_currency: "NGN", to_currency: "USD", amount: 50_000, reference: "wd_1" });
  });

  it.each([
    ["a missing rate", { reference: "r", to_amount: 1, expiry_in_seconds: 60 }],
    ["a zero amount", { reference: "r", rate: 1, to_amount: 0, expiry_in_seconds: 60 }],
    ["no expiry", { reference: "r", rate: 1, to_amount: 1 }],
    ["no reference", { rate: 1, to_amount: 1, expiry_in_seconds: 60 }],
  ])("rejects an answer with %s", async (_label, data) => {
    const { kora } = koraReturning(200, ok(data));

    await expect(
      getConversionQuote(kora, { toCurrency: "USD", amountKobo: 5_000_000, reference: "wd_1" }, NOW)
    ).rejects.toMatchObject({ status: 502 });
  });

  it("refuses naira-to-naira, bad currencies and bad amounts without calling Kora", async () => {
    const { kora, fetchMock } = koraReturning(200, rateResponse);

    await expect(getConversionQuote(kora, { toCurrency: "NGN", amountKobo: 100, reference: "x" })).rejects.toThrow(
      "INVALID_CURRENCY"
    );
    await expect(getConversionQuote(kora, { toCurrency: "usd", amountKobo: 100, reference: "x" })).rejects.toThrow(
      "INVALID_CURRENCY"
    );
    await expect(getConversionQuote(kora, { toCurrency: "USD", amountKobo: 0, reference: "x" })).rejects.toThrow(
      "INVALID_AMOUNT"
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("initiateConversion", () => {
  const params = {
    quote,
    toCurrency: "USD",
    amountKobo: 5_000_000,
    customerName: "Ada Lovelace",
    customerEmail: "ada@example.com",
    narration: "2kay withdrawal",
  };

  const converted = ok({ reference: "conv_1", status: "success", converted_amount: 33.1, exchange_rate: 0.000662 });

  it("locks in the quoted rate", async () => {
    const { kora, fetchMock } = koraReturning(200, converted);

    const result = await initiateConversion(kora, params, NOW);

    expect(result).toEqual({ reference: "conv_1", status: "success", convertedAmount: 33.1 });

    const request = sentRequest(fetchMock);
    expect(request.url).toBe("https://kora.example.com/merchant/api/v1/conversions");
    expect(request.body).toEqual({
      rate_reference: "rate_abc",
      amount: 50_000,
      from_currency: "NGN",
      to_currency: "USD",
      customer_name: "Ada Lovelace",
      customer_email: "ada@example.com",
      narration: "2kay withdrawal",
    });
  });

  it("refuses an expired quote without calling Kora", async () => {
    const { kora, fetchMock } = koraReturning(200, converted);

    const later = new Date(NOW.getTime() + 61_000);
    await expect(initiateConversion(kora, params, later)).rejects.toThrow("QUOTE_EXPIRED");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fails on an unusable answer", async () => {
    const { kora } = koraReturning(200, ok({ status: "success" }));

    await expect(initiateConversion(kora, params, NOW)).rejects.toMatchObject({ status: 502 });
  });

  it("passes Kora's error through, for example when the balance is too low", async () => {
    const { kora } = koraReturning(400, { status: false, message: "Insufficient balance" });

    await expect(initiateConversion(kora, params, NOW)).rejects.toMatchObject({
      status: 400,
      message: "Insufficient balance",
    });
  });
});
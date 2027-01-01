import { describe, it, expect, vi } from "vitest";
import type { KoraClient } from "../kora/koraClient.js";
import { createFlutterwaveClient } from "./flutterwaveClient.js";
import { flutterwavePayouts, normalizeFlutterwaveTransferStatus } from "./flutterwavePayouts.js";
import { asPayouts, koraPayouts } from "./payouts.js";

const reply = (status: number, body: unknown) => vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status }));
const make = (f: ReturnType<typeof vi.fn>) => flutterwavePayouts(createFlutterwaveClient({ secretKey: "FLWSECK_TEST-x", baseUrl: "https://api.flutterwave.com", fetchImpl: f as never }));

const bank = { reference: "2kay_w_12345", amount: 5000, currency: "NGN", bankCode: "044", accountNumber: "0690000040", customerName: "Ada Obi", customerEmail: "a@b.co", narration: "2kay withdrawal" };
const mobile = { reference: "2kay_w_67890", amount: 120.5, currency: "GHS", mobileMoney: { operator: "mtn-gh", number: "233244300001" }, customerName: "Ada Obi", customerEmail: "a@b.co", narration: "2kay withdrawal" };

describe("flutterwavePayouts.submit", () => {
  it("sends a naira bank transfer", async () => {
    const f = reply(200, { status: "success", data: { status: "NEW", reference: bank.reference } });
    expect(await make(f).submit(bank)).toEqual({ kind: "submitted", status: "processing" });
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe("https://api.flutterwave.com/v3/transfers");
    expect(JSON.parse(init.body)).toMatchObject({ account_bank: "044", account_number: "0690000040", amount: 5000, currency: "NGN", debit_currency: "NGN", reference: "2kay_w_12345", beneficiary_name: "Ada Obi" });
  });

  it("sends mobile money with Flutterwave's operator code, paid from the naira balance", async () => {
    const f = reply(200, { status: "success", data: { status: "NEW" } });
    await make(f).submit(mobile);
    expect(JSON.parse(f.mock.calls[0]![1].body)).toMatchObject({ account_bank: "MTN", account_number: "233244300001", amount: 120.5, currency: "GHS", debit_currency: "NGN" });
    await make(f).submit({ ...mobile, currency: "KES", mobileMoney: { operator: "safaricom-ke", number: "254712345678" } });
    expect(JSON.parse(f.mock.calls[1]![1].body)).toMatchObject({ account_bank: "MPS" });
  });

  it("treats a clear refusal as rejected, so the money can safely go back", async () => {
    const out = await make(reply(400, { status: "error", message: "Insufficient funds" })).submit(bank);
    expect(out).toEqual({ kind: "rejected", message: "Insufficient funds" });
  });

  it("never treats a network failure or a server error as a refusal", async () => {
    expect(await make(vi.fn().mockRejectedValue(new Error("down"))).submit(bank)).toEqual({ kind: "uncertain" });
    expect(await make(reply(503, { status: "error", message: "busy" })).submit(bank)).toEqual({ kind: "uncertain" });
  });

  it("treats 'reference already exists' as already sent, not as a refusal", async () => {
    const out = await make(reply(400, { status: "error", message: "Payout with this ref already exists" })).submit(bank);
    expect(out).toEqual({ kind: "submitted", status: "processing" });
  });

  it("refuses bad input before calling Flutterwave", async () => {
    const f = reply(200, {});
    await expect(make(f).submit({ ...bank, reference: "abc" })).rejects.toThrow("INVALID_REFERENCE");
    await expect(make(f).submit({ ...bank, amount: 0 })).rejects.toThrow("INVALID_AMOUNT");
    await expect(make(f).submit({ ...bank, bankCode: undefined })).rejects.toThrow("INVALID_DESTINATION");
    await expect(make(f).submit({ ...mobile, mobileMoney: { operator: "other", number: "1" } })).rejects.toThrow("INVALID_DESTINATION");
    expect(f).not.toHaveBeenCalled();
  });
});

describe("flutterwavePayouts.verify", () => {
  it.each([["SUCCESSFUL", "success"], ["FAILED", "failed"], ["NEW", "processing"], ["PENDING", "processing"], ["WEIRD", "unknown"]])("maps %s to %s", (raw, expected) => {
    expect(normalizeFlutterwaveTransferStatus(raw)).toBe(expected);
  });

  it("finds the transfer by our reference", async () => {
    const f = reply(200, { status: "success", data: [{ reference: "other", status: "FAILED" }, { reference: "2kay_w_12345", status: "SUCCESSFUL" }] });
    expect(await make(f).verify("2kay_w_12345")).toBe("success");
    expect(f.mock.calls[0]![0]).toBe("https://api.flutterwave.com/v3/transfers?reference=2kay_w_12345");
  });

  it("answers unknown, never failed, when it cannot find the transfer", async () => {
    expect(await make(reply(200, { status: "success", data: [] })).verify("2kay_w_12345")).toBe("unknown");
    expect(await make(reply(200, { status: "success", data: [{ reference: "other", status: "FAILED" }] })).verify("2kay_w_12345")).toBe("unknown");
  });
});

describe("flutterwavePayouts other calls", () => {
  it("resolves an account name", async () => {
    const f = reply(200, { status: "success", data: { account_name: " ADA OBI ", account_number: "0690000040" } });
    expect(await make(f).resolveBankAccount({ bankCode: "044", accountNumber: "0690000040" })).toEqual({ accountName: "ADA OBI" });
    expect(JSON.parse(f.mock.calls[0]![1].body)).toEqual({ account_number: "0690000040", account_bank: "044" });
  });

  it("rejects a malformed account before calling Flutterwave", async () => {
    const f = reply(200, {});
    await expect(make(f).resolveBankAccount({ bankCode: "044", accountNumber: "12" })).rejects.toThrow();
    expect(f).not.toHaveBeenCalled();
  });

  it("lists banks", async () => {
    const f = reply(200, { status: "success", data: [{ id: 1, code: "044", name: "Access Bank" }, { code: 5 }] });
    expect(await make(f).listBanks("NG")).toEqual([{ code: "044", name: "Access Bank" }]);
  });

  it("quotes naira into another currency and rounds down", async () => {
    // 1 GHS costs N100: N1,000 buys 10 GHS
    const f = reply(200, { status: "success", data: { rate: 100, source: { currency: "NGN", amount: 100 }, destination: { currency: "GHS", amount: 1 } } });
    const now = new Date("2026-12-30T10:00:00Z");
    const q = await make(f).quote({ toCurrency: "GHS", amountKobo: 100_050, reference: "q1" }, now);
    expect(q).toMatchObject({ rateReference: "fw_rate_q1", toAmount: 10.00 });
    expect(q.expiresAt.getTime()).toBe(now.getTime() + 120_000);
    expect(f.mock.calls[0]![0]).toBe("https://api.flutterwave.com/v3/transfers/rates?amount=1&destination_currency=GHS&source_currency=NGN");
  });

  it("refuses an unusable rate, naira-to-naira, and an expired quote", async () => {
    await expect(make(reply(200, { status: "success", data: {} })).quote({ toCurrency: "GHS", amountKobo: 100_000, reference: "q" })).rejects.toMatchObject({ status: 502 });
    await expect(make(reply(200, {})).quote({ toCurrency: "NGN", amountKobo: 100_000, reference: "q" })).rejects.toThrow("INVALID_CURRENCY");
    const p = make(reply(200, {}));
    const quote = { rateReference: "r", rate: 0.01, toAmount: 10, expiresAt: new Date("2026-12-30T10:00:00Z") };
    const params = { quote, toCurrency: "GHS", amountKobo: 100_000, customerName: "A", customerEmail: "a@b.co", narration: "n" };
    await expect(p.convert(params, new Date("2026-12-30T10:00:01Z"))).rejects.toThrow("QUOTE_EXPIRED");
    expect(await p.convert(params, new Date("2026-12-30T09:59:00Z"))).toEqual({ reference: "r", status: "success", convertedAmount: 10 });
  });
});

describe("asPayouts", () => {
  it("wraps Kora's client and passes a Payouts through unchanged", () => {
    const kora = { get: vi.fn(), post: vi.fn(), listBanks: vi.fn() } as unknown as KoraClient;
    expect(asPayouts(kora).name).toBe("kora");
    const mine = koraPayouts(kora);
    expect(asPayouts(mine)).toBe(mine);
  });
});
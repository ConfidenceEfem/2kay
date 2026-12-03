import { describe, it, expect } from "vitest";
import { koraReturning, koraUnreachable, ok, sentRequest } from "../test/koraHttp.js";
import { normalizePayoutStatus, submitPayout, verifyPayout } from "./payout.js";
import type { PayoutParams } from "./payout.js";

const params: PayoutParams = {
  reference: "2kay_wd_abc123",
  amount: 500,
  currency: "NGN",
  bankCode: "044",
  accountNumber: "0123456789",
  customerName: "Ada Lovelace",
  customerEmail: "ada@example.com",
  narration: "2kay withdrawal",
  notificationUrl: "https://api.example.com/webhooks/kora",
};

describe("submitPayout", () => {
  it("sends the payout in the shape Kora documents", async () => {
    const { kora, fetchMock } = koraReturning(200, ok({ status: "processing", reference: params.reference }));

    await submitPayout(kora, params);

    const request = sentRequest(fetchMock);
    expect(request.url).toBe("https://kora.example.com/merchant/api/v1/transactions/disburse");
    expect(request.method).toBe("POST");
    expect(request.body).toEqual({
      reference: "2kay_wd_abc123",
      destination: {
        type: "bank_account",
        amount: 500,
        currency: "NGN",
        narration: "2kay withdrawal",
        bank_account: { bank: "044", account: "0123456789" },
        customer: { name: "Ada Lovelace", email: "ada@example.com" },
      },
      notification_url: "https://api.example.com/webhooks/kora",
    });
  });

  it("rounds the amount to two decimal places", async () => {
    const { kora, fetchMock } = koraReturning(200, ok({ status: "processing" }));

    await submitPayout(kora, { ...params, amount: 33.1049999 });

    expect(sentRequest(fetchMock).body.destination.amount).toBe(33.1);
  });

  it("reports an accepted payout and its status", async () => {
    const processing = koraReturning(200, ok({ status: "processing" }));
    const done = koraReturning(200, ok({ status: "success" }));

    expect(await submitPayout(processing.kora, params)).toEqual({ kind: "submitted", status: "processing" });
    expect(await submitPayout(done.kora, params)).toEqual({ kind: "submitted", status: "success" });
  });

  it.each([400, 401, 403, 422, 429])("treats a clear refusal (HTTP %s) as rejected, so a refund is safe", async (status) => {
    const { kora } = koraReturning(status, { status: false, message: "Insufficient balance" });

    expect(await submitPayout(kora, params)).toEqual({ kind: "rejected", message: "Insufficient balance" });
  });

  it("treats an answer of status:false on HTTP 200 as rejected", async () => {
    const { kora } = koraReturning(200, { status: false, message: "Invalid account" });

    expect(await submitPayout(kora, params)).toEqual({ kind: "rejected", message: "Invalid account" });
  });

  it.each([500, 502, 503, 504, 408])("treats HTTP %s as uncertain, never as failed", async (status) => {
    const { kora } = koraReturning(status, { status: false, message: "Gateway problem" });

    expect(await submitPayout(kora, params)).toEqual({ kind: "uncertain" });
  });

  it("treats a network failure as uncertain", async () => {
    const { kora } = koraUnreachable();

    expect(await submitPayout(kora, params)).toEqual({ kind: "uncertain" });
  });

  it("does not hide bugs in our own code as payout answers", async () => {
    const { kora } = koraReturning(200, ok({}));
    const broken = { ...kora, post: () => Promise.reject(new TypeError("our bug")) } as typeof kora;

    await expect(submitPayout(broken, params)).rejects.toThrow("our bug");
  });

  it("refuses bad input without calling Kora", async () => {
    const { kora, fetchMock } = koraReturning(200, ok({}));

    await expect(submitPayout(kora, { ...params, reference: "abc" })).rejects.toThrow("INVALID_REFERENCE");
    await expect(submitPayout(kora, { ...params, amount: 0 })).rejects.toThrow("INVALID_AMOUNT");
    await expect(submitPayout(kora, { ...params, amount: Number.NaN })).rejects.toThrow("INVALID_AMOUNT");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("verifyPayout", () => {
  it("looks the payout up by reference and returns its status", async () => {
    const { kora, fetchMock } = koraReturning(200, ok({ status: "success", reference: "2kay_wd_abc123" }));

    expect(await verifyPayout(kora, "2kay_wd_abc123")).toBe("success");
    expect(sentRequest(fetchMock).url).toBe("https://kora.example.com/merchant/api/v1/transactions/2kay_wd_abc123");
  });

  it("reports a failed payout", async () => {
    const { kora } = koraReturning(200, ok({ status: "failed" }));

    expect(await verifyPayout(kora, "2kay_wd_abc123")).toBe("failed");
  });

  it("reports an unrecognised status as unknown, never as failed", async () => {
    const { kora } = koraReturning(200, ok({ status: "reversal_pending" }));

    expect(await verifyPayout(kora, "2kay_wd_abc123")).toBe("unknown");
  });

  it("lets errors through, so the caller knows the question went unanswered", async () => {
    const { kora } = koraReturning(500, { status: false, message: "down" });

    await expect(verifyPayout(kora, "2kay_wd_abc123")).rejects.toMatchObject({ status: 500 });
  });
});

describe("normalizePayoutStatus", () => {
  it.each([
    ["success", "success"],
    ["SUCCESSFUL", "success"],
    ["failed", "failed"],
    ["processing", "processing"],
    ["pending", "processing"],
    ["something-new", "unknown"],
    [undefined, "unknown"],
    [42, "unknown"],
  ])("maps %j to %s", (raw, expected) => {
    expect(normalizePayoutStatus(raw)).toBe(expected);
  });
});
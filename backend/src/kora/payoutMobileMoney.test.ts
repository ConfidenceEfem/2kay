import { describe, it, expect } from "vitest";
import { koraReturning, ok, sentRequest } from "../test/koraHttp.js";
import { submitPayout } from "./payout.js";
import type { PayoutParams } from "./payout.js";

const params: PayoutParams = {
  reference: "2kay_wd_abc123",
  amount: 14,
  currency: "GHS",
  mobileMoney: { operator: "mtn-gh", number: "233244300001" },
  customerName: "Ada Lovelace",
  customerEmail: "ada@example.com",
  narration: "2kay withdrawal",
};

describe("submitPayout to mobile money", () => {
  it("sends a mobile money destination in the shape Kora documents", async () => {
    const { kora, fetchMock } = koraReturning(200, ok({ status: "processing" }));

    expect(await submitPayout(kora, params)).toEqual({ kind: "submitted", status: "processing" });

    expect(sentRequest(fetchMock).body.destination).toEqual({
      type: "mobile_money",
      amount: 14,
      currency: "GHS",
      narration: "2kay withdrawal",
      mobile_money: { operator: "mtn-gh", mobile_number: "233244300001" },
      customer: { name: "Ada Lovelace", email: "ada@example.com" },
    });
  });

  it("treats a clear refusal as rejected and a gateway error as uncertain, as for bank payouts", async () => {
    const refused = koraReturning(400, { status: false, message: "Invalid number" });
    const gateway = koraReturning(503, { status: false, message: "Bad Gateway" });

    expect(await submitPayout(refused.kora, params)).toEqual({ kind: "rejected", message: "Invalid number" });
    expect(await submitPayout(gateway.kora, params)).toEqual({ kind: "uncertain" });
  });

  it("refuses a payout with no destination at all, without calling Kora", async () => {
    const { kora, fetchMock } = koraReturning(200, ok({}));
    const { mobileMoney: _removed, ...noDestination } = params;

    await expect(submitPayout(kora, noDestination)).rejects.toThrow("INVALID_DESTINATION");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
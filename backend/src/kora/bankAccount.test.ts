import { describe, it, expect } from "vitest";
import { koraReturning, ok, sentRequest } from "../test/koraHttp.js";
import { resolveBankAccount } from "./bankAccount.js";

const lookup = { bankCode: "044", accountNumber: "0123456789" };

describe("resolveBankAccount", () => {
  it("returns the account name", async () => {
    const { kora, fetchMock } = koraReturning(
      200,
      ok({ bank_name: "Access Bank", account_number: "0123456789", account_name: " ADA LOVELACE " })
    );

    expect(await resolveBankAccount(kora, lookup)).toEqual({ accountName: "ADA LOVELACE" });

    const request = sentRequest(fetchMock);
    expect(request.url).toBe("https://kora.example.com/merchant/api/v1/misc/banks/resolve");
    expect(request.body).toEqual({ bank: "044", account: "0123456789", currency: "NGN" });
  });

  it("fails when Kora returns no name", async () => {
    const { kora } = koraReturning(200, ok({ account_number: "0123456789" }));

    await expect(resolveBankAccount(kora, lookup)).rejects.toMatchObject({ status: 502 });
  });

  it("passes Kora's error through for an account that doesn't exist", async () => {
    const { kora } = koraReturning(400, { status: false, message: "Could not resolve account" });

    await expect(resolveBankAccount(kora, lookup)).rejects.toMatchObject({ status: 400 });
  });

  it("refuses malformed input without calling Kora", async () => {
    const { kora, fetchMock } = koraReturning(200, ok({}));

    await expect(resolveBankAccount(kora, { ...lookup, accountNumber: "123" })).rejects.toThrow();
    await expect(resolveBankAccount(kora, { ...lookup, bankCode: "abc" })).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
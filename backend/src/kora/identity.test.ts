import { describe, it, expect } from "vitest";
import { koraReturning, ok, sentRequest } from "../test/koraHttp.js";
import { verifyBvn } from "./identity.js";

const input = { bvn: "22212345678", firstName: "Ada", lastName: "Lovelace", dateOfBirth: "1995-03-14" };

const match = (value: string, matched: unknown) => ({ value, match: matched });

const record = (matches: [unknown, unknown, unknown] = [true, true, true]) =>
  ok({
    first_name: "ADA",
    last_name: "LOVELACE",
    validation: {
      first_name: match("Ada", matches[0]),
      last_name: match("Lovelace", matches[1]),
      date_of_birth: match("1995-03-14", matches[2]),
    },
  });

describe("verifyBvn", () => {
  it("asks Kora to check the details, with the person's consent", async () => {
    const { kora, fetchMock } = koraReturning(200, record());

    await verifyBvn(kora, input);

    const request = sentRequest(fetchMock);
    expect(request.url).toBe("https://kora.example.com/merchant/api/v1/identities/ng/bvn");
    expect(request.method).toBe("POST");
    expect(request.body).toEqual({
      id: "22212345678",
      verification_consent: true,
      validation: { first_name: "Ada", last_name: "Lovelace", date_of_birth: "1995-03-14" },
    });
  });

  it("verifies when everything matches, using the name on the official record", async () => {
    const { kora } = koraReturning(200, record());

    expect(await verifyBvn(kora, input)).toEqual({ verified: true, fullName: "ADA LOVELACE" });
  });

  it.each([
    [[false, true, true]],
    [[true, false, true]],
    [[true, true, false]],
  ])("does not verify when one check fails: %j", async (matches) => {
    const { kora } = koraReturning(200, record(matches as [boolean, boolean, boolean]));

    expect(await verifyBvn(kora, input)).toEqual({ verified: false, reason: "NO_MATCH" });
  });

  it("does not verify when Kora's answer is unclear", async () => {
    const stringTrue = koraReturning(200, record(["true", "true", "true"]));
    const missing = koraReturning(200, ok({ first_name: "ADA", last_name: "LOVELACE" }));

    expect((await verifyBvn(stringTrue.kora, input)).verified).toBe(false);
    expect((await verifyBvn(missing.kora, input)).verified).toBe(false);
  });

  it("refuses invalid input without calling Kora", async () => {
    const { kora, fetchMock } = koraReturning(200, record());

    await expect(verifyBvn(kora, { ...input, bvn: "123" })).rejects.toThrow();
    await expect(verifyBvn(kora, { ...input, dateOfBirth: "14/03/1995" })).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("passes Kora's errors through", async () => {
    const { kora } = koraReturning(400, { status: false, message: "Invalid BVN" });

    await expect(verifyBvn(kora, input)).rejects.toMatchObject({ status: 400 });
  });

  it("never returns the BVN", async () => {
    const { kora } = koraReturning(200, record());

    expect(JSON.stringify(await verifyBvn(kora, input))).not.toContain("22212345678");
  });
});
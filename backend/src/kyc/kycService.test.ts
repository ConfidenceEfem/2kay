import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import type { Db } from "../db/client.js";
import { koraReturning, koraUnreachable, ok } from "../test/koraHttp.js";
import { createTestDb, hasTestDb, resetDb } from "../test/db.js";
import { KycError, verifyUserKyc } from "./kycService.js";

const input = { bvn: "22212345678", firstName: "Ada", lastName: "Lovelace", dateOfBirth: "1995-03-14" };

const matching = ok({
  first_name: "ADA",
  last_name: "LOVELACE",
  validation: {
    first_name: { value: "Ada", match: true },
    last_name: { value: "Lovelace", match: true },
    date_of_birth: { value: "1995-03-14", match: true },
  },
});

const mismatching = ok({
  first_name: "ADA",
  last_name: "LOVELACE",
  validation: {
    first_name: { value: "Ada", match: true },
    last_name: { value: "Lovelace", match: true },
    date_of_birth: { value: "1995-03-14", match: false },
  },
});

describe.skipIf(!hasTestDb)("kyc service", () => {
  let db: Db;
  let userId: string;

  beforeAll(() => {
    db = createTestDb();
  });

  beforeEach(async () => {
    await resetDb(db);
    userId = (await db.user.create({ data: { email: "ada@example.com", passwordHash: "x" } })).id;
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  it("verifies the person and saves only their verified name", async () => {
    const { kora } = koraReturning(200, matching);

    expect(await verifyUserKyc(db, kora, userId, input)).toEqual({ verified: true, fullName: "ADA LOVELACE" });

    const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
    expect(user.kycFullName).toBe("ADA LOVELACE");
    expect(user.kycVerifiedAt).not.toBeNull();
    expect(JSON.stringify(user)).not.toContain("22212345678"); // the BVN is stored nowhere
  });

  it("saves nothing when the details do not match", async () => {
    const { kora } = koraReturning(200, mismatching);

    expect(await verifyUserKyc(db, kora, userId, input)).toEqual({ verified: false });

    const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
    expect(user.kycVerifiedAt).toBeNull();
    expect(user.kycFullName).toBeNull();
  });

  it("does not ask Kora again for someone who is already verified", async () => {
    const first = koraReturning(200, matching);
    await verifyUserKyc(db, first.kora, userId, input);

    const second = koraReturning(200, mismatching);
    const result = await verifyUserKyc(db, second.kora, userId, input);

    expect(result).toEqual({ verified: true, fullName: "ADA LOVELACE" });
    expect(second.fetchMock).not.toHaveBeenCalled();
  });

  it("rejects malformed input without calling Kora", async () => {
    const { kora, fetchMock } = koraReturning(200, matching);

    const error = await verifyUserKyc(db, kora, userId, { ...input, bvn: "123" }).catch((e) => e);

    expect(error).toBeInstanceOf(KycError);
    expect(error.code).toBe("INVALID_INPUT");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("saves nothing when Kora fails", async () => {
    const { kora } = koraUnreachable();

    await expect(verifyUserKyc(db, kora, userId, input)).rejects.toMatchObject({ status: 0 });
    expect((await db.user.findUniqueOrThrow({ where: { id: userId } })).kycVerifiedAt).toBeNull();
  });

  it("fails for a user that does not exist", async () => {
    const { kora } = koraReturning(200, matching);

    await expect(verifyUserKyc(db, kora, "no_such_user", input)).rejects.toMatchObject({ code: "USER_NOT_FOUND" });
  });
});
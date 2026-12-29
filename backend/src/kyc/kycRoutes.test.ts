import { describe, it, expect, vi, beforeAll, beforeEach, afterAll, afterEach } from "vitest";
import request from "supertest";
import { createApp } from "../app.js";
import { signToken } from "../auth/token.js";
import type { Db } from "../db/client.js";
import { createVerifiedUser } from "../test/fixtures.js";
import { koraRouter, ok } from "../test/koraHttp.js";
import type { Reply } from "../test/koraHttp.js";
import { createTestDb, hasTestDb, resetDb } from "../test/db.js";

const jwt = { secret: "s".repeat(32), expiresInSeconds: 60 };
const body = { bvn: "22212345678", firstName: "Ada", lastName: "Lovelace", dateOfBirth: "1995-03-14" };

const matching: Reply = {
  status: 200,
  body: ok({
    first_name: "ADA",
    last_name: "LOVELACE",
    validation: {
      first_name: { value: "Ada", match: true },
      last_name: { value: "Lovelace", match: true },
      date_of_birth: { value: "1995-03-14", match: true },
    },
  }),
};

describe.skipIf(!hasTestDb)("kyc routes", () => {
  let db: Db;
  let userId: string;
  let token: string;

  beforeAll(() => {
    db = createTestDb();
  });

  beforeEach(async () => {
    await resetDb(db);
    vi.spyOn(console, "error").mockImplementation(() => {});
    ({ userId } = await createVerifiedUser(db, { verified: false, balanceKobo: 0 }));
    token = signToken(userId, jwt);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  const appWith = (reply: Reply) => {
    const fake = koraRouter({ "POST /identities/ng/bvn": () => reply });
    return { app: createApp({ db, jwt, kora: fake.kora, koraSecretKey: "k" }), fetchMock: fake.fetchMock };
  };

  const verify = (app: ReturnType<typeof createApp>, payload: object = body) =>
    request(app).post("/kyc/bvn").set("Authorization", `Bearer ${token}`).send(payload);

  it("requires login", async () => {
    const { app } = appWith(matching);

    expect((await request(app).get("/kyc")).status).toBe(401);
    expect((await request(app).post("/kyc/bvn").send(body)).status).toBe(401);
  });

  it("starts as not verified", async () => {
    const { app } = appWith(matching);

    const response = await request(app).get("/kyc").set("Authorization", `Bearer ${token}`);

    expect(response.body).toMatchObject({ verified: false, tier: "NONE", ninVerified: false });
    expect(response.body.nextLimits).toMatchObject({ withdrawDailyKobo: 5_000_000 }); // what the BVN check would unlock
  });

  it("verifies the person, remembers it, and never echoes the BVN", async () => {
    const { app } = appWith(matching);

    const response = await verify(app);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ verified: true, fullName: "ADA LOVELACE" });
    expect(JSON.stringify(response.body)).not.toContain("22212345678");

    const status = await request(app).get("/kyc").set("Authorization", `Bearer ${token}`);
    expect(status.body).toMatchObject({ verified: true, fullName: "ADA LOVELACE", tier: "BVN", ninVerified: false });
    expect(status.body.limits).toMatchObject({ sendPerGiftKobo: 2_000_000, withdrawDailyKobo: 5_000_000 });
    expect(status.body.nextLimits).toMatchObject({ sendPerGiftKobo: 50_000_000, withdrawDailyKobo: 50_000_000 }); // after NIN
  });

  it("reports how much of the limits the person has used", async () => {
    const { app } = appWith(matching);
    const user = await db.user.findFirstOrThrow();
    const identity = await db.socialIdentity.create({ data: { platform: "TELEGRAM", username: "ada_u", userId: user.id } });
    const mk = (status: "PAID" | "FAILED", amountKobo: number, hoursAgo: number, ref: string) =>
      db.withdrawal.create({
        data: { userId: user.id, identityId: identity.id, amountKobo, status, createdAt: new Date(Date.now() - hoursAgo * 3_600_000), payoutCurrency: "NGN", destinationType: "bank_account", destinationCode: "044", destinationAccount: "0123456789", payoutReference: ref },
      });
    await mk("PAID", 100_000, 2, "r1");
    await mk("PAID", 200_000, 72, "r2");
    await mk("FAILED", 999_000, 1, "r3"); // gave the money back, so it does not count
    const status = await request(app).get("/kyc").set("Authorization", `Bearer ${token}`);
    expect(status.body.usage).toEqual({ withdrawnTodayKobo: 100_000, withdrawn30dKobo: 300_000, sent30dKobo: 0 });
  });

  it("answers not verified, without an error, when the details do not match", async () => {
    const mismatch: Reply = {
      status: 200,
      body: ok({ validation: { first_name: { match: true }, last_name: { match: false }, date_of_birth: { match: true } } }),
    };

    const response = await verify(appWith(mismatch).app);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ verified: false });
  });

  it("answers not verified when Kora cannot find that BVN", async () => {
    const notFound: Reply = { status: 404, body: { status: false, message: "BVN not found" } };

    const response = await verify(appWith(notFound).app);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ verified: false });
  });

  it.each([500, 401, 403])("answers 502 when Kora fails with %s, without leaking details or the BVN", async (status) => {
    const failing: Reply = { status, body: { status: false, message: "internal provider detail" } };

    const response = await verify(appWith(failing).app);

    expect(response.status).toBe(502);
    expect(response.body.error.code).toBe("VERIFICATION_UNAVAILABLE");
    expect(JSON.stringify(response.body)).not.toContain("internal provider detail");

    const logged = JSON.stringify(vi.mocked(console.error).mock.calls);
    expect(logged).not.toContain("22212345678");
  });

  it("returns 400 with issues for bad input, without calling Kora", async () => {
    const { app, fetchMock } = appWith(matching);

    const response = await verify(app, { ...body, bvn: "123" });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INVALID_INPUT");
    expect(response.body.error.issues.length).toBeGreaterThanOrEqual(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not ask Kora again for someone already verified", async () => {
    const { app, fetchMock } = appWith(matching);

    await verify(app);
    await verify(app);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
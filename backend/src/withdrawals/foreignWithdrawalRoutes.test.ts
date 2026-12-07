import { describe, it, expect, vi, beforeAll, beforeEach, afterAll, afterEach } from "vitest";
import request from "supertest";
import { createApp } from "../app.js";
import { signToken } from "../auth/token.js";
import type { Db } from "../db/client.js";
import { createVerifiedUser, gatewayError } from "../test/fixtures.js";
import { foreignKora } from "../test/foreignFixtures.js";
import { createTestDb, hasTestDb, resetDb } from "../test/db.js";

const jwt = { secret: "s".repeat(32), expiresInSeconds: 60 };

describe.skipIf(!hasTestDb)("foreign withdrawal routes", () => {
  let db: Db;
  let identityId: string;
  let token: string;

  beforeAll(() => {
    db = createTestDb();
  });

  beforeEach(async () => {
    await resetDb(db);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const user = await createVerifiedUser(db, { balanceKobo: 1_000_000 });
    identityId = user.identityId;
    token = signToken(user.userId, jwt);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  const appWith = (fake = foreignKora()) =>
    createApp({ db, jwt, kora: fake.kora, koraSecretKey: "k", backendUrl: "https://api.example.com" });

  const auth = (req: request.Test) => req.set("Authorization", `Bearer ${token}`);
  const quote = (app: ReturnType<typeof createApp>, overrides = {}) =>
    auth(request(app).post("/withdrawals/quote")).send({ identityId, tokens: 20, currency: "GHS", ...overrides });

  it("requires login for the new routes", async () => {
    const app = appWith();

    expect((await request(app).get("/withdrawals/options")).status).toBe(401);
    expect((await request(app).post("/withdrawals/quote").send({})).status).toBe(401);
  });

  it("describes where money can go", async () => {
    const response = await auth(request(appWith()).get("/withdrawals/options"));

    expect(response.status).toBe(200);
    expect(response.body.minTokens).toBe(5);
    expect(response.body.foreign.maxTokens).toBe(50);
    expect(response.body.foreign.currencies.map((c: { code: string }) => c.code)).toEqual(["GHS", "KES"]);
    expect(response.body.foreign.currencies[0]).toMatchObject({ country: "Ghana", operators: ["mtn-gh"] });
  });

  it("quotes a live price", async () => {
    const response = await quote(appWith());

    expect(response.status).toBe(200);
    expect(response.body.quote).toMatchObject({ currency: "GHS", toAmount: 14, amountKobo: 200_000 });
    expect(response.body.quote.quoteToken).toBeTruthy();
  });

  it("completes a withdrawal from a quote, and shows nothing sensitive", async () => {
    const app = appWith();
    const { quoteToken } = (await quote(app)).body.quote;

    const response = await auth(request(app).post("/withdrawals")).send({
      quoteToken,
      operator: "mtn-gh",
      mobileNumber: "233244300001",
    });

    expect(response.status).toBe(201);
    expect(response.body.withdrawal).toMatchObject({ status: "PROCESSING", payoutCurrency: "GHS", payoutAmount: 1_400 });
    expect(JSON.stringify(response.body)).not.toContain("233244300001");
    expect(JSON.stringify(response.body)).not.toContain("2kay_wd_");
    expect(response.body.withdrawal).not.toHaveProperty("failureReason");
  });

  it("never shows Kora's raw error text when a withdrawal fails", async () => {
    const fake = foreignKora({ conversion: { status: 400, body: { status: false, message: "Insufficient balance" } } });
    const app = appWith(fake);
    const { quoteToken } = (await quote(app)).body.quote;

    const response = await auth(request(app).post("/withdrawals")).send({
      quoteToken,
      operator: "mtn-gh",
      mobileNumber: "233244300001",
    });

    expect(response.body.withdrawal.status).toBe("FAILED");
    expect(JSON.stringify(response.body)).not.toContain("Insufficient balance");
  });

  it("still handles naira withdrawals when no quote token is sent", async () => {
    const response = await auth(request(appWith()).post("/withdrawals")).send({
      identityId,
      tokens: 5,
      bankCode: "044",
      accountNumber: "0123456789",
    });

    // Reaches the naira flow: the fake has no account lookup, so it fails there, not on a missing quote
    expect(response.body.error?.code).not.toBe("QUOTE_INVALID");
  });

  it("answers 400 for an unsupported currency and a garbage quote", async () => {
    const app = appWith();

    const currency = await quote(app, { currency: "USD" });
    expect(currency.status).toBe(400);
    expect(currency.body.error.code).toBe("CURRENCY_NOT_SUPPORTED");

    const garbage = await auth(request(app).post("/withdrawals")).send({
      quoteToken: "garbage",
      operator: "mtn-gh",
      mobileNumber: "233244300001",
    });
    expect(garbage.status).toBe(400);
    expect(garbage.body.error.code).toBe("QUOTE_INVALID");
  });

  it("answers 409 when a quote is used twice", async () => {
    const app = appWith();
    const { quoteToken } = (await quote(app)).body.quote;
    const body = { quoteToken, operator: "mtn-gh", mobileNumber: "233244300001" };

    await auth(request(app).post("/withdrawals")).send(body);
    const second = await auth(request(app).post("/withdrawals")).send(body);

    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe("QUOTE_USED");
  });

  it("answers 502, and leaves the balance alone, when no rate can be had", async () => {
    const response = await quote(appWith(foreignKora({ rates: gatewayError })));

    expect(response.status).toBe(502);
    expect(response.body.error.code).toBe("PAYMENT_PROVIDER_ERROR");
    expect((await db.socialIdentity.findUniqueOrThrow({ where: { id: identityId } })).balanceKobo).toBe(1_000_000);
  });
});
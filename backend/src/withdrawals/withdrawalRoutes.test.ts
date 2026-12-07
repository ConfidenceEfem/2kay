import { describe, it, expect, vi, beforeAll, beforeEach, afterAll, afterEach } from "vitest";
import request from "supertest";
import { createApp } from "../app.js";
import { signToken } from "../auth/token.js";
import type { Db } from "../db/client.js";
import { createVerifiedUser, gatewayError, payoutKora, withdrawalInput } from "../test/fixtures.js";
import { koraRouter, ok } from "../test/koraHttp.js";
import { createTestDb, hasTestDb, resetDb } from "../test/db.js";
import { requestWithdrawal } from "./withdrawalService.js";

const jwt = { secret: "s".repeat(32), expiresInSeconds: 60 };
const BACKEND = "https://api.example.com";

describe.skipIf(!hasTestDb)("withdrawal routes", () => {
  let db: Db;
  let userId: string;
  let identityId: string;
  let token: string;

  beforeAll(() => {
    db = createTestDb();
  });

  beforeEach(async () => {
    await resetDb(db);
    vi.spyOn(console, "error").mockImplementation(() => {});
    ({ userId, identityId } = await createVerifiedUser(db)); // 10 tokens
    token = signToken(userId, jwt);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  const appWith = (fake: { kora: ReturnType<typeof payoutKora>["kora"] }) =>
    createApp({ db, jwt, kora: fake.kora, koraSecretKey: "k", backendUrl: BACKEND });

  const auth = (req: request.Test) => req.set("Authorization", `Bearer ${token}`);
  const create = (app: ReturnType<typeof createApp>, overrides = {}) =>
    auth(request(app).post("/withdrawals")).send(withdrawalInput(identityId, overrides));

  const balance = async () => (await db.socialIdentity.findUniqueOrThrow({ where: { id: identityId } })).balanceKobo;

  it("requires login on every route", async () => {
    const app = appWith(payoutKora());

    expect((await request(app).post("/withdrawals").send({})).status).toBe(401);
    expect((await request(app).get("/withdrawals")).status).toBe(401);
    expect((await request(app).get("/withdrawals/abc")).status).toBe(401);
  });

  describe("POST /withdrawals", () => {
    it("starts a withdrawal and shows nothing sensitive", async () => {
      const response = await create(appWith(payoutKora()));

      expect(response.status).toBe(201);
      expect(response.body.withdrawal).toMatchObject({
        status: "PROCESSING",
        amountKobo: 50_000,
        payoutCurrency: "NGN",
        destinationName: "ADA LOVELACE",
      });
      expect(JSON.stringify(response.body)).not.toContain("0123456789");
      expect(JSON.stringify(response.body)).not.toContain("2kay_wd_");
      expect(await balance()).toBe(50_000);
    });

    it("answers 403 when the person has not completed KYC", async () => {
      await db.user.update({ where: { id: userId }, data: { kycVerifiedAt: null, kycFullName: null } });

      const response = await create(appWith(payoutKora()));

      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe("KYC_REQUIRED");
      expect(await balance()).toBe(100_000);
    });

    it("answers 404 for a handle that is not theirs", async () => {
      const response = await create(appWith(payoutKora()), { identityId: "someone_elses" });

      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe("IDENTITY_NOT_FOUND");
    });

    it("answers 422 when the bank account is in someone else's name", async () => {
      const response = await create(appWith(payoutKora({ accountName: "GRACE HOPPER" })));

      expect(response.status).toBe(422);
      expect(response.body.error.code).toBe("NAME_MISMATCH");
      expect(await balance()).toBe(100_000);
    });

    it("answers 422 when the bank account does not exist", async () => {
      const fake = koraRouter({
        "POST /misc/banks/resolve": () => ({ status: 400, body: { status: false, message: "Could not resolve" } }),
      });

      const response = await create(appWith(fake));

      expect(response.status).toBe(422);
      expect(response.body.error.code).toBe("ACCOUNT_NOT_FOUND");
    });

    it("answers 409 when the balance is too low", async () => {
      const response = await create(appWith(payoutKora()), { tokens: 11 });

      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe("INSUFFICIENT_BALANCE");
    });

    it("answers 400 with issues for bad input", async () => {
      const response = await create(appWith(payoutKora()), { tokens: 2, accountNumber: "12" });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe("INVALID_INPUT");
      expect(response.body.error.issues.length).toBeGreaterThanOrEqual(2);
    });

    it("answers 502 and leaves the balance alone when Kora is down before the payout", async () => {
      const fake = koraRouter({
        "POST /misc/banks/resolve": () => ({ status: 500, body: { status: false, message: "provider detail" } }),
      });

      const response = await create(appWith(fake));

      expect(response.status).toBe(502);
      expect(response.body.error.code).toBe("PAYMENT_PROVIDER_ERROR");
      expect(JSON.stringify(response.body)).not.toContain("provider detail");
      expect(await balance()).toBe(100_000);
    });
  });

  describe("GET /withdrawals", () => {
    it("lists only the caller's own withdrawals", async () => {
      await create(appWith(payoutKora()));

      const other = await createVerifiedUser(db, { email: "grace@example.com", username: "grace_hopper", fullName: "GRACE HOPPER" });
      await requestWithdrawal(
        db,
        { kora: payoutKora({ accountName: "GRACE HOPPER" }).kora },
        { id: other.userId },
        withdrawalInput(other.identityId)
      );

      const response = await auth(request(appWith(payoutKora())).get("/withdrawals"));

      expect(response.status).toBe(200);
      expect(response.body.withdrawals).toHaveLength(1);
      expect(response.body.withdrawals[0].destinationName).toBe("ADA LOVELACE");
    });
  });

  describe("GET /withdrawals/:id", () => {
    // A withdrawal whose payout answer was lost, so it is still open
    async function openWithdrawalId() {
      const response = await create(appWith(payoutKora({ disburse: gatewayError })));
      return response.body.withdrawal.id as string;
    }

    const read = (id: string, verify: { status: number; body: unknown }) =>
      auth(request(appWith(payoutKora({ verify }))).get(`/withdrawals/${id}`));

    it("returns 404 for someone else's withdrawal or an unknown one", async () => {
      const other = await createVerifiedUser(db, { email: "grace@example.com", username: "grace_hopper", fullName: "GRACE HOPPER" });
      await requestWithdrawal(
        db,
        { kora: payoutKora({ accountName: "GRACE HOPPER" }).kora },
        { id: other.userId },
        withdrawalInput(other.identityId)
      );
      const theirs = await db.withdrawal.findFirstOrThrow({ where: { userId: other.userId } });

      const ok404 = { status: 200, body: ok({ status: "success" }) };
      expect((await read(theirs.id, ok404)).status).toBe(404);
      expect((await read("nope", ok404)).status).toBe(404);
      expect((await db.withdrawal.findUniqueOrThrow({ where: { id: theirs.id } })).status).toBe("PROCESSING");
    });

    it("settles an open withdrawal as paid when Kora confirms the payout", async () => {
      const id = await openWithdrawalId();

      const response = await read(id, { status: 200, body: ok({ status: "success" }) });

      expect(response.body.withdrawal.status).toBe("PAID");
      expect(JSON.stringify(response.body)).not.toContain("2kay_wd_");
    });

    it("settles an open withdrawal as failed, and refunds, when Kora says it failed", async () => {
      const id = await openWithdrawalId();
      expect(await balance()).toBe(50_000);

      const response = await read(id, { status: 200, body: ok({ status: "failed" }) });

      expect(response.body.withdrawal.status).toBe("FAILED");
      expect(await balance()).toBe(100_000);
    });

    it("leaves it open, without an error, when Kora cannot answer", async () => {
      const id = await openWithdrawalId();

      const response = await read(id, gatewayError);

      expect(response.status).toBe(200);
      expect(response.body.withdrawal.status).toBe("PROCESSING");
      expect(await balance()).toBe(50_000);
    });
  });
});
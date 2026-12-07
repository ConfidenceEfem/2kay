import { describe, it, expect, vi, beforeAll, beforeEach, afterAll, afterEach } from "vitest";
import type { Db } from "../db/client.js";
import { verifyIdentityLedger } from "../ledger/ledgerService.js";
import { createVerifiedUser, gatewayError } from "../test/fixtures.js";
import { convertedReply, foreignKora, ratesReply } from "../test/foreignFixtures.js";
import { bodiesSentTo, ok } from "../test/koraHttp.js";
import { createTestDb, hasTestDb, resetDb } from "../test/db.js";
import { confirmForeignWithdrawal, quoteForeignWithdrawal } from "./foreignWithdrawalService.js";
import { settleWithdrawal } from "./withdrawalService.js";

const SECRET = "q".repeat(32);
const NOTIFY = "https://api.example.com/webhooks/kora";
const DISBURSE = "POST /transactions/disburse";
const CONVERT = "POST /conversions";

describe.skipIf(!hasTestDb)("foreign withdrawals", () => {
  let db: Db;
  let userId: string;
  let identityId: string;

  beforeAll(() => {
    db = createTestDb();
  });

  beforeEach(async () => {
    await resetDb(db);
    vi.spyOn(console, "error").mockImplementation(() => {});
    ({ userId, identityId } = await createVerifiedUser(db, { balanceKobo: 1_000_000 })); // 100 tokens
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  const deps = (fake: ReturnType<typeof foreignKora>, extra: object = {}) => ({
    kora: fake.kora,
    jwtSecret: SECRET,
    notificationUrl: NOTIFY,
    ...extra,
  });

  const quote = (fake = foreignKora(), overrides = {}) =>
    quoteForeignWithdrawal(db, deps(fake), { id: userId }, { identityId, tokens: 20, currency: "GHS", ...overrides });

  const confirm = (fake: ReturnType<typeof foreignKora>, token: string, overrides = {}, extra: object = {}) =>
    confirmForeignWithdrawal(db, deps(fake, extra), { id: userId }, {
      quoteToken: token,
      operator: "mtn-gh",
      mobileNumber: "233244300001",
      ...overrides,
    });

  const balance = async () => (await db.socialIdentity.findUniqueOrThrow({ where: { id: identityId } })).balanceKobo;
  const ledgerTypes = async () => (await db.ledgerEntry.findMany({ orderBy: { createdAt: "asc" } })).map((e) => e.type);

  describe("quoteForeignWithdrawal", () => {
    it("returns a live price and a signed quote, without touching the balance", async () => {
      const fake = foreignKora();

      const result = await quote(fake);

      expect(result).toMatchObject({ currency: "GHS", tokens: 20, amountKobo: 200_000, rate: 0.007, toAmount: 14 });
      expect(result.quoteToken.length).toBeGreaterThan(20);
      expect(bodiesSentTo(fake.fetchMock, "POST /conversions/rates")[0]).toMatchObject({
        from_currency: "NGN",
        to_currency: "GHS",
        amount: 2_000,
      });
      expect(await balance()).toBe(1_000_000);
      expect(await db.withdrawal.count()).toBe(0);
    });

    it("refuses currencies we cannot pay out", async () => {
      await expect(quote(foreignKora(), { currency: "USD" })).rejects.toMatchObject({ code: "CURRENCY_NOT_SUPPORTED" });
      await expect(quote(foreignKora(), { currency: "NGN" })).rejects.toMatchObject({ code: "CURRENCY_NOT_SUPPORTED" });
    });

    it.each([{ tokens: 4 }, { tokens: 51 }, { tokens: 20.5 }])("refuses the amount %j", async (overrides) => {
      const fake = foreignKora();

      await expect(quote(fake, overrides)).rejects.toMatchObject({ code: "INVALID_INPUT" });
      expect(fake.fetchMock).not.toHaveBeenCalled();
    });

    it("refuses an amount that converts to less than the smallest payout", async () => {
      const tiny = foreignKora({ rates: { status: 200, body: ok({ reference: "r", rate: 0.0035, to_amount: 7, expiry_in_seconds: 60 }) } });

      await expect(quote(tiny)).rejects.toMatchObject({ code: "INVALID_INPUT" });
    });

    it("refuses someone who has not completed KYC, a handle that is not theirs, or too little balance", async () => {
      await expect(quote(foreignKora(), { identityId: "nope" })).rejects.toMatchObject({ code: "IDENTITY_NOT_FOUND" });
      await expect(quote(foreignKora(), { tokens: 50 })).resolves.toBeDefined(); // 50 tokens is allowed
      await db.socialIdentity.update({ where: { id: identityId }, data: { balanceKobo: 100_000 } });
      await expect(quote(foreignKora())).rejects.toMatchObject({ code: "INSUFFICIENT_BALANCE" });

      await db.user.update({ where: { id: userId }, data: { kycVerifiedAt: null, kycFullName: null } });
      await expect(quote(foreignKora())).rejects.toMatchObject({ code: "KYC_REQUIRED" });
    });

    it("passes Kora's failure through when no rate can be had", async () => {
      const down = foreignKora({ rates: gatewayError });

      await expect(quote(down)).rejects.toMatchObject({ status: 503 });
    });
  });

  describe("confirmForeignWithdrawal", () => {
    it("takes the naira, converts it, pays out, and records everything", async () => {
      const fake = foreignKora();
      const { quoteToken } = await quote(fake);

      const result = await confirm(fake, quoteToken);

      expect(result).toMatchObject({ status: "PROCESSING", amountKobo: 200_000, payoutCurrency: "GHS", payoutAmount: 1_400 });
      expect(await balance()).toBe(800_000);

      const stored = await db.withdrawal.findFirstOrThrow();
      expect(stored).toMatchObject({
        destinationType: "mobile_money",
        destinationCode: "mtn-gh",
        destinationAccount: "233244300001",
        conversionReference: "conv_1",
        fxRate: 0.007,
      });

      expect(bodiesSentTo(fake.fetchMock, CONVERT)[0]).toMatchObject({
        rate_reference: "rate_1",
        amount: 2_000,
        from_currency: "NGN",
        to_currency: "GHS",
      });

      const [payout] = bodiesSentTo(fake.fetchMock, DISBURSE);
      expect(payout.reference).toBe(stored.payoutReference);
      expect(payout.destination).toMatchObject({
        type: "mobile_money",
        amount: 14,
        currency: "GHS",
        mobile_money: { operator: "mtn-gh", mobile_number: "233244300001" },
      });
    });

    it("marks the withdrawal paid when Kora says the payout is already done", async () => {
      const fake = foreignKora({ disburse: { status: 200, body: ok({ status: "success" }) } });
      const { quoteToken } = await quote(fake);

      expect((await confirm(fake, quoteToken)).status).toBe("PAID");
    });

    it("refunds when the conversion is clearly refused, and never sends a payout", async () => {
      const fake = foreignKora({ conversion: { status: 400, body: { status: false, message: "Insufficient balance" } } });
      const { quoteToken } = await quote(fake);

      const result = await confirm(fake, quoteToken);

      expect(result.status).toBe("FAILED");
      expect(await balance()).toBe(1_000_000);
      expect(await ledgerTypes()).toEqual(["GIFT_CREDIT", "WITHDRAWAL_DEBIT", "WITHDRAWAL_REFUND"]);
      expect(bodiesSentTo(fake.fetchMock, DISBURSE)).toHaveLength(0);
    });

    it("holds the money for review when the conversion outcome is unknown, and never sends a payout", async () => {
      const fake = foreignKora({ conversion: gatewayError });
      const { quoteToken } = await quote(fake);

      const result = await confirm(fake, quoteToken);

      expect(result.status).toBe("NEEDS_REVIEW");
      expect(await balance()).toBe(800_000);
      expect(await ledgerTypes()).toEqual(["GIFT_CREDIT", "WITHDRAWAL_DEBIT"]);
      expect(bodiesSentTo(fake.fetchMock, DISBURSE)).toHaveLength(0);
    });

    it("refunds when the payout is refused after a successful conversion, and keeps the conversion on record", async () => {
      const fake = foreignKora({ disburse: { status: 400, body: { status: false, message: "Invalid number" } } });
      const { quoteToken } = await quote(fake);

      const result = await confirm(fake, quoteToken);

      expect(result.status).toBe("FAILED");
      expect(await balance()).toBe(1_000_000);
      expect((await db.withdrawal.findFirstOrThrow()).conversionReference).toBe("conv_1");
      expect((await verifyIdentityLedger(db, identityId)).consistent).toBe(true);
    });

    it("holds the money when the payout outcome is unknown, and settles it later", async () => {
      const fake = foreignKora({ disburse: gatewayError });
      const { quoteToken } = await quote(fake);

      const result = await confirm(fake, quoteToken);
      expect(result.status).toBe("PROCESSING");
      expect(await balance()).toBe(800_000);

      const withdrawal = await db.withdrawal.findFirstOrThrow();
      const later = foreignKora({ verify: { status: 200, body: ok({ status: "success" }) } });
      expect(await settleWithdrawal(db, later.kora, withdrawal.payoutReference)).toBe("paid");
    });

    it("lets a quote be used only once", async () => {
      const fake = foreignKora();
      const { quoteToken } = await quote(fake);

      await confirm(fake, quoteToken);
      await expect(confirm(fake, quoteToken)).rejects.toMatchObject({ code: "QUOTE_USED" });

      expect(await db.withdrawal.count()).toBe(1);
      expect(await balance()).toBe(800_000);
      expect(bodiesSentTo(fake.fetchMock, CONVERT)).toHaveLength(1);
    });

    it("lets only one of two simultaneous submissions of the same quote through", async () => {
      const fake = foreignKora();
      const { quoteToken } = await quote(fake);

      const results = await Promise.allSettled([confirm(fake, quoteToken), confirm(fake, quoteToken)]);

      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
      expect(rejected.reason).toMatchObject({ code: "QUOTE_USED" });
      expect(await balance()).toBe(800_000);
      expect(bodiesSentTo(fake.fetchMock, CONVERT)).toHaveLength(1);
    });

    it("refuses an expired quote before taking any money", async () => {
      const fake = foreignKora();
      const { quoteToken } = await quote(fake);

      const later = () => new Date(Date.now() + 5 * 60_000);
      await expect(confirm(fake, quoteToken, {}, { now: later })).rejects.toMatchObject({ code: "QUOTE_EXPIRED" });

      expect(await balance()).toBe(1_000_000);
      expect(await db.withdrawal.count()).toBe(0);
    });

    it("refuses a quote that belongs to someone else, and garbage", async () => {
      const fake = foreignKora();
      const { quoteToken } = await quote(fake);
      const other = await createVerifiedUser(db, { email: "grace@example.com", username: "grace_hopper", fullName: "GRACE HOPPER" });

      await expect(
        confirmForeignWithdrawal(db, deps(fake), { id: other.userId }, {
          quoteToken,
          operator: "mtn-gh",
          mobileNumber: "233244300001",
        })
      ).rejects.toMatchObject({ code: "QUOTE_INVALID" });
      await expect(confirm(fake, "garbage")).rejects.toMatchObject({ code: "QUOTE_INVALID" });
      expect(await db.withdrawal.count()).toBe(0);
    });

    it("refuses a bad provider or phone number, before taking any money", async () => {
      const fake = foreignKora();
      const { quoteToken } = await quote(fake);
      const callsAfterQuote = fake.fetchMock.mock.calls.length;

      await expect(confirm(fake, quoteToken, { operator: "safaricom-ke" })).rejects.toMatchObject({ code: "INVALID_INPUT" });
      await expect(confirm(fake, quoteToken, { mobileNumber: "0244300001" })).rejects.toMatchObject({ code: "INVALID_INPUT" });

      expect(fake.fetchMock.mock.calls.length).toBe(callsAfterQuote);
      expect(await balance()).toBe(1_000_000);
    });

    it("refuses if KYC was removed after the quote, or the balance fell short", async () => {
      const fake = foreignKora();
      const { quoteToken } = await quote(fake);

      await db.socialIdentity.update({ where: { id: identityId }, data: { balanceKobo: 100_000 } });
      await expect(confirm(fake, quoteToken)).rejects.toMatchObject({ code: "INSUFFICIENT_BALANCE" });
      expect(await db.withdrawal.count()).toBe(0);

      await db.user.update({ where: { id: userId }, data: { kycVerifiedAt: null, kycFullName: null } });
      await expect(confirm(fake, quoteToken)).rejects.toMatchObject({ code: "KYC_REQUIRED" });
    });
  });
});
import { describe, it, expect, vi, beforeAll, beforeEach, afterAll, afterEach } from "vitest";
import type { Db } from "../db/client.js";
import { verifyIdentityLedger, postCredit } from "../ledger/ledgerService.js";
import type { Reply } from "../test/koraHttp.js";
import { bodiesSentTo, koraRouter, ok } from "../test/koraHttp.js";
import { createTestDb, hasTestDb, resetDb } from "../test/db.js";
import {
  WithdrawalError,
  flagStaleWithdrawals,
  requestWithdrawal,
  settleWithdrawal,
} from "./withdrawalService.js";

const NOTIFY = "https://api.example.com/webhooks/kora";
const DISBURSE = "POST /transactions/disburse";

const processing: Reply = { status: 200, body: ok({ status: "processing" }) };
const gatewayError: Reply = { status: 503, body: { status: false, message: "Bad Gateway" } };

describe.skipIf(!hasTestDb)("withdrawal service", () => {
  let db: Db;
  let userId: string;
  let identityId: string;

  beforeAll(() => {
    db = createTestDb();
  });

  beforeEach(async () => {
    await resetDb(db);
    vi.spyOn(console, "error").mockImplementation(() => {});

    // A verified user holding 10 tokens (₦1,000) on a claimed Telegram handle
    userId = (
      await db.user.create({
        data: { email: "ada@example.com", passwordHash: "x", kycVerifiedAt: new Date(), kycFullName: "ADA LOVELACE" },
      })
    ).id;
    identityId = (
      await db.socialIdentity.create({
        data: { platform: "TELEGRAM", username: "ada_lovelace", userId, platformUserId: "777001", verifiedAt: new Date() },
      })
    ).id;
    await db.$transaction((tx) =>
      postCredit(tx, {
        identityId,
        amountKobo: 100_000,
        type: "GIFT_CREDIT",
        refId: "seed",
        idempotencyKey: "gift:seed:credit",
      })
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  // A fake Kora where the account lookup works and the payout answers as given
  const kora = (disburse: () => Reply | Promise<Reply> = () => processing, accountName = "ADA LOVELACE") =>
    koraRouter({
      "POST /misc/banks/resolve": () => ({ status: 200, body: ok({ account_name: accountName }) }),
      [DISBURSE]: disburse,
      "GET /transactions/*": () => ({ status: 200, body: ok({ status: "processing" }) }),
    });

  const input = (overrides = {}) => ({
    identityId,
    tokens: 5,
    bankCode: "044",
    accountNumber: "0123456789",
    ...overrides,
  });

  const withdraw = (fake: ReturnType<typeof kora>, overrides = {}) =>
    requestWithdrawal(db, { kora: fake.kora, notificationUrl: NOTIFY }, { id: userId }, input(overrides));

  const balance = async () => (await db.socialIdentity.findUniqueOrThrow({ where: { id: identityId } })).balanceKobo;
  const ledgerTypes = async () => (await db.ledgerEntry.findMany({ orderBy: { createdAt: "asc" } })).map((e) => e.type);

  describe("requestWithdrawal", () => {
    it("takes the money, sends the payout, and leaves the withdrawal processing", async () => {
      const fake = kora();

      const result = await withdraw(fake);

      expect(result).toMatchObject({
        status: "PROCESSING",
        amountKobo: 50_000,
        payoutCurrency: "NGN",
        destinationName: "ADA LOVELACE",
      });
      expect(await balance()).toBe(50_000);
      expect(await ledgerTypes()).toEqual(["GIFT_CREDIT", "WITHDRAWAL_DEBIT"]);

      const [sent] = bodiesSentTo(fake.fetchMock, DISBURSE);
      expect(sent.destination).toMatchObject({
        type: "bank_account",
        amount: 500,
        currency: "NGN",
        bank_account: { bank: "044", account: "0123456789" },
      });
      expect(sent.reference).toMatch(/^2kay_wd_[0-9a-f]{24}$/);
      expect(sent.notification_url).toBe(NOTIFY);
    });

    it("marks the withdrawal paid when Kora says it is already done", async () => {
      const fake = kora(() => ({ status: 200, body: ok({ status: "success" }) }));

      expect((await withdraw(fake)).status).toBe("PAID");
      expect(await balance()).toBe(50_000);
    });

    it("refunds exactly once when Kora clearly refuses the payout", async () => {
      const fake = kora(() => ({ status: 400, body: { status: false, message: "Insufficient balance" } }));

      const result = await withdraw(fake);

      expect(result.status).toBe("FAILED");
      expect(result.failureReason).toBe("Insufficient balance");
      expect(await balance()).toBe(100_000);
      expect(await ledgerTypes()).toEqual(["GIFT_CREDIT", "WITHDRAWAL_DEBIT", "WITHDRAWAL_REFUND"]);
      expect((await verifyIdentityLedger(db, identityId)).consistent).toBe(true);
    });

    it.each([
      ["a gateway error", gatewayError],
      ["a timeout", { status: 408, body: { status: false, message: "Request timeout" } }],
    ])("keeps the money held and does NOT refund after %s", async (_label, reply) => {
      const result = await withdraw(kora(() => reply));

      expect(result.status).toBe("PROCESSING");
      expect(await balance()).toBe(50_000);
      expect(await ledgerTypes()).toEqual(["GIFT_CREDIT", "WITHDRAWAL_DEBIT"]);
    });

    it("keeps the money held and does NOT refund when the network fails", async () => {
      const result = await withdraw(
        kora(() => {
          throw new TypeError("fetch failed");
        })
      );

      expect(result.status).toBe("PROCESSING");
      expect(await balance()).toBe(50_000);
    });

    it("refuses someone who has not completed KYC, before touching anything", async () => {
      await db.user.update({ where: { id: userId }, data: { kycVerifiedAt: null, kycFullName: null } });
      const fake = kora();

      await expect(withdraw(fake)).rejects.toMatchObject({ code: "KYC_REQUIRED" });

      expect(fake.fetchMock).not.toHaveBeenCalled();
      expect(await balance()).toBe(100_000);
    });

    describe("money held for a running fundraiser", () => {
      // N50,000 raised for a fundraiser that ends in 30 days, on top of the N1,000 already on the handle
      async function runningFundraiser() {
        const campaign = await db.campaign.create({ data: { slug: "fees-1", title: "School fees", identityId, endsAt: new Date(Date.now() + 30 * 86_400_000) } });
        await db.$transaction((tx) => postCredit(tx, { identityId, amountKobo: 5_000_000, type: "GIFT_CREDIT", refId: "camp1", idempotencyKey: "gift:camp1:credit" }));
        await db.gift.create({
          data: { tokens: 500, amountKobo: 5_000_000, paymentCurrency: "NGN", recipientId: identityId, campaignId: campaign.id, status: "FUNDED", fundedAt: new Date(), senderEmail: "giver@example.com", koraReference: "ref_camp1" },
        });
        return campaign;
      }

      it("lets the owner withdraw only what is not held, before touching Kora", async () => {
        await runningFundraiser();
        const fake = kora();

        const error = await withdraw(fake, { tokens: 11 }).catch((e) => e); // N1,100: more than the N1,000 that is free
        expect(error).toMatchObject({ code: "FUNDS_LOCKED" });
        expect(error.issues[0]).toContain("₦50,000 raised for your fundraiser \"School fees\" is held until");
        expect(error.issues[0]).toContain("You can withdraw up to ₦1,000 now");
        expect(fake.fetchMock).not.toHaveBeenCalled();

        await expect(withdraw(kora(), { tokens: 10 })).resolves.toMatchObject({ status: "PROCESSING" });
      });

      it("keeps holding the money when the owner ends the fundraiser early", async () => {
        const campaign = await runningFundraiser();
        await db.campaign.update({ where: { id: campaign.id }, data: { closedAt: new Date() } });

        await expect(withdraw(kora(), { tokens: 400 })).rejects.toMatchObject({ code: "FUNDS_LOCKED" });
      });

      it("releases the money once the end date has passed", async () => {
        const campaign = await runningFundraiser();
        await db.campaign.update({ where: { id: campaign.id }, data: { endsAt: new Date(Date.now() - 1000) } });

        await expect(withdraw(kora(), { tokens: 400 })).resolves.toMatchObject({ status: "PROCESSING" }); // N40,000
      });

      it("does not hold money from fundraisers made before the end-date rule", async () => {
        await db.campaign.create({ data: { slug: "old-1", title: "Old one", identityId } });
        await db.$transaction((tx) => postCredit(tx, { identityId, amountKobo: 5_000_000, type: "GIFT_CREDIT", refId: "old1", idempotencyKey: "gift:old1:credit" }));

        await expect(withdraw(kora(), { tokens: 400 })).resolves.toMatchObject({ status: "PROCESSING" });
      });
    });

    describe("withdrawal limits", () => {
      // Top up the balance so the limit, not the balance, is what stops the withdrawal
      const fund = (kobo: number) =>
        db.$transaction((tx) => postCredit(tx, { identityId, amountKobo: kobo, type: "GIFT_CREDIT", refId: `big${kobo}`, idempotencyKey: `gift:big${kobo}:credit` }));

      it("refuses more than N50,000 a day at BVN level, before touching Kora or the balance", async () => {
        await fund(10_000_000);
        const fake = kora();

        await expect(withdraw(fake, { tokens: 501 })).rejects.toMatchObject({ code: "LIMIT_EXCEEDED" });

        expect(fake.fetchMock).not.toHaveBeenCalled();
        expect(await balance()).toBe(10_100_000);
      });

      it("counts what was already withdrawn today", async () => {
        await fund(10_000_000);
        await withdraw(kora(), { tokens: 400 }); // N40,000

        const error = await withdraw(kora(), { tokens: 200 }).catch((e) => e); // N20,000 more: N60,000 in a day
        expect(error).toMatchObject({ code: "LIMIT_EXCEEDED" });
        expect(error.issues[0]).toContain("₦10,000 is left");
      });

      it("does not count a withdrawal that failed and was refunded", async () => {
        await fund(10_000_000);
        const refused: Reply = { status: 400, body: { status: false, message: "Rejected" } };
        await withdraw(kora(() => refused), { tokens: 500 }); // N50,000, refused by Kora and given back

        await expect(withdraw(kora(), { tokens: 500 })).resolves.toMatchObject({ status: "PROCESSING" });
      });

      it("raises the limit after the NIN check", async () => {
        await fund(30_000_000);
        await db.user.update({ where: { id: userId }, data: { ninVerifiedAt: new Date() } });

        await expect(withdraw(kora(), { tokens: 2_000 })).resolves.toMatchObject({ status: "PROCESSING" }); // N200,000
      });

      it("lets only one of two simultaneous withdrawals through when together they pass the day limit", async () => {
        await fund(10_000_000);

        const results = await Promise.allSettled([withdraw(kora(), { tokens: 300 }), withdraw(kora(), { tokens: 300 })]);

        expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
        expect(results.find((r) => r.status === "rejected")).toMatchObject({ reason: { code: "LIMIT_EXCEEDED" } });
      });
    });

    it("refuses a handle that belongs to someone else, or does not exist", async () => {
      const other = await db.socialIdentity.create({ data: { platform: "TELEGRAM", username: "someone_else" } });

      await expect(withdraw(kora(), { identityId: other.id })).rejects.toMatchObject({ code: "IDENTITY_NOT_FOUND" });
      await expect(withdraw(kora(), { identityId: "nope" })).rejects.toMatchObject({ code: "IDENTITY_NOT_FOUND" });
    });

    it("refuses a bank account in someone else's name, without taking any money", async () => {
      const fake = kora(() => processing, "GRACE HOPPER");

      await expect(withdraw(fake)).rejects.toMatchObject({ code: "NAME_MISMATCH" });

      expect(await balance()).toBe(100_000);
      expect(await db.withdrawal.count()).toBe(0);
      expect(bodiesSentTo(fake.fetchMock, DISBURSE)).toHaveLength(0);
    });

    it("accepts an account name with extra words such as a middle name", async () => {
      const result = await withdraw(kora(() => processing, "ADA AUGUSTA LOVELACE"));

      expect(result.status).toBe("PROCESSING");
    });

    it("reports an account that does not exist", async () => {
      const fake = koraRouter({
        "POST /misc/banks/resolve": () => ({ status: 400, body: { status: false, message: "Could not resolve account" } }),
      });

      await expect(withdraw(fake as ReturnType<typeof kora>)).rejects.toMatchObject({ code: "ACCOUNT_NOT_FOUND" });
      expect(await db.withdrawal.count()).toBe(0);
    });

    it("does not blame the user when Kora itself is down", async () => {
      const fake = koraRouter({
        "POST /misc/banks/resolve": () => ({ status: 500, body: { status: false, message: "down" } }),
      });

      await expect(withdraw(fake as ReturnType<typeof kora>)).rejects.toMatchObject({ status: 500 });
      expect(await balance()).toBe(100_000);
    });

    it("refuses to withdraw more than the balance, without calling the payout", async () => {
      const fake = kora();

      await expect(withdraw(fake, { tokens: 11 })).rejects.toMatchObject({ code: "INSUFFICIENT_BALANCE" });

      expect(await db.withdrawal.count()).toBe(0);
      expect(bodiesSentTo(fake.fetchMock, DISBURSE)).toHaveLength(0);
    });

    it("rejects invalid input without calling Kora", async () => {
      const fake = kora();

      for (const bad of [{ tokens: 4 }, { tokens: 5.5 }, { accountNumber: "123" }, { bankCode: "abc" }]) {
        const error = await withdraw(fake, bad).catch((e) => e);
        expect(error).toBeInstanceOf(WithdrawalError);
        expect(error.code).toBe("INVALID_INPUT");
      }
      expect(fake.fetchMock).not.toHaveBeenCalled();
    });

    it("lets only one of two simultaneous withdrawals through when the balance covers one", async () => {
      const fake = kora();

      const results = await Promise.allSettled([withdraw(fake, { tokens: 6 }), withdraw(fake, { tokens: 6 })]);

      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
      expect(rejected.reason).toMatchObject({ code: "INSUFFICIENT_BALANCE" });

      expect(await balance()).toBe(40_000);
      expect(await db.withdrawal.count()).toBe(1);
      expect(bodiesSentTo(fake.fetchMock, DISBURSE)).toHaveLength(1);
    });
  });

  describe("settleWithdrawal", () => {
    // A withdrawal whose payout answer was lost: money held, status PROCESSING
    async function uncertainWithdrawal() {
      await withdraw(kora(() => gatewayError));
      return db.withdrawal.findFirstOrThrow();
    }

    const verifyAnswer = (status: string) =>
      koraRouter({ "GET /transactions/*": () => ({ status: 200, body: ok({ status }) }) }).kora;

    it("marks the withdrawal paid when Kora confirms the payout", async () => {
      const w = await uncertainWithdrawal();

      expect(await settleWithdrawal(db, verifyAnswer("success"), w.payoutReference)).toBe("paid");
      expect((await db.withdrawal.findUniqueOrThrow({ where: { id: w.id } })).status).toBe("PAID");
      expect(await balance()).toBe(50_000);
    });

    it("refunds when Kora confirms the payout failed, and only once", async () => {
      const w = await uncertainWithdrawal();
      const failed = verifyAnswer("failed");

      expect(await settleWithdrawal(db, failed, w.payoutReference)).toBe("refunded");
      expect(await settleWithdrawal(db, failed, w.payoutReference)).toBe("already_final");

      expect(await balance()).toBe(100_000);
      expect(await ledgerTypes()).toEqual(["GIFT_CREDIT", "WITHDRAWAL_DEBIT", "WITHDRAWAL_REFUND"]);
    });

    it("refunds only once when two settlements run at the same moment", async () => {
      const w = await uncertainWithdrawal();
      const failed = verifyAnswer("failed");

      const outcomes = await Promise.all([
        settleWithdrawal(db, failed, w.payoutReference),
        settleWithdrawal(db, failed, w.payoutReference),
      ]);

      expect(outcomes.filter((o) => o === "refunded")).toHaveLength(1);
      expect(await balance()).toBe(100_000);
      expect((await verifyIdentityLedger(db, identityId)).consistent).toBe(true);
    });

    it.each(["processing", "pending", "something-new"])("keeps holding the money when Kora says %s", async (status) => {
      const w = await uncertainWithdrawal();

      expect(await settleWithdrawal(db, verifyAnswer(status), w.payoutReference)).toBe("unconfirmed");
      expect(await balance()).toBe(50_000);
    });

    it("keeps holding the money when Kora cannot answer", async () => {
      const w = await uncertainWithdrawal();
      const down = koraRouter({ "GET /transactions/*": () => ({ status: 500, body: { status: false, message: "down" } }) });

      expect(await settleWithdrawal(db, down.kora, w.payoutReference)).toBe("unconfirmed");
      expect(await balance()).toBe(50_000);
    });

    it("never refunds a withdrawal that is already paid", async () => {
      const w = await uncertainWithdrawal();
      await settleWithdrawal(db, verifyAnswer("success"), w.payoutReference);

      expect(await settleWithdrawal(db, verifyAnswer("failed"), w.payoutReference)).toBe("already_final");
      expect(await balance()).toBe(50_000);
      expect((await db.withdrawal.findUniqueOrThrow({ where: { id: w.id } })).status).toBe("PAID");
    });

    it("reports a reference it does not know", async () => {
      expect(await settleWithdrawal(db, verifyAnswer("success"), "2kay_wd_unknown")).toBe("not_found");
    });
  });

  describe("flagStaleWithdrawals", () => {
    const HOUR = 60 * 60 * 1000;

    it("flags old processing withdrawals for review, but not recent ones", async () => {
      await withdraw(kora(() => gatewayError));
      const old = await db.withdrawal.findFirstOrThrow();
      await db.withdrawal.update({ where: { id: old.id }, data: { updatedAt: new Date(Date.now() - 2 * HOUR) } });

      await withdraw(kora(() => gatewayError), { tokens: 5 }); // a recent one

      expect(await flagStaleWithdrawals(db, HOUR)).toBe(1);
      expect((await db.withdrawal.findUniqueOrThrow({ where: { id: old.id } })).status).toBe("NEEDS_REVIEW");
      expect(await db.withdrawal.count({ where: { status: "PROCESSING" } })).toBe(1);
      expect(await balance()).toBe(0); // the money stays held either way
    });

    it("still lets Kora's answer settle a flagged withdrawal", async () => {
      await withdraw(kora(() => gatewayError));
      const w = await db.withdrawal.findFirstOrThrow();
      await db.withdrawal.update({ where: { id: w.id }, data: { updatedAt: new Date(Date.now() - 2 * HOUR) } });
      await flagStaleWithdrawals(db, HOUR);

      const failed = koraRouter({ "GET /transactions/*": () => ({ status: 200, body: ok({ status: "failed" }) }) }).kora;

      expect(await settleWithdrawal(db, failed, w.payoutReference)).toBe("refunded");
      expect(await balance()).toBe(100_000);
    });
  });
});
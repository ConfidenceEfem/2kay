import { randomBytes } from "node:crypto";
import { z } from "zod";
import type { Db } from "../db/client.js";
import { tokensToKobo } from "../gifts/money.js";
import { namesMatch } from "../kyc/nameMatch.js";
import { resolveBankAccount } from "../kora/bankAccount.js";
import { KoraApiError } from "../kora/koraClient.js";
import type { KoraClient } from "../kora/koraClient.js";
import { submitPayout, verifyPayout } from "../kora/payout.js";
import type { PayoutSubmission } from "../kora/payout.js";
import { InsufficientBalanceError, postCredit, postDebit } from "../ledger/ledgerService.js";
import { enforceFundraiserLock } from "../limits/fundraiserLock.js";
import { recordWithdrawalFlags } from "../review/recordFlags.js";
import { enforceNotFrozen } from "../review/freeze.js";
import { enforceWithdrawalLimit, enforceWithdrawalLimitLocked } from "../limits/withdrawalLimits.js";

export const MIN_WITHDRAWAL_TOKENS = 5; // ₦500

export type WithdrawalErrorCode =
  | "INVALID_INPUT"
  | "KYC_REQUIRED"
  | "LIMIT_EXCEEDED"
  | "FUNDS_LOCKED"
  | "IDENTITY_FROZEN"
  | "IDENTITY_NOT_FOUND"
  | "ACCOUNT_NOT_FOUND"
  | "NAME_MISMATCH"
  | "INSUFFICIENT_BALANCE"
  | "CURRENCY_NOT_SUPPORTED"
  | "QUOTE_INVALID"
  | "QUOTE_EXPIRED"
  | "QUOTE_USED";

export class WithdrawalError extends Error {
  constructor(
    public readonly code: WithdrawalErrorCode,
    public readonly issues: string[] = []
  ) {
    super(code);
    this.name = "WithdrawalError";
  }
}

export const withdrawalInputSchema = z.object({
  identityId: z.string().min(1),
  tokens: z.number().int().min(MIN_WITHDRAWAL_TOKENS, `The minimum withdrawal is ${MIN_WITHDRAWAL_TOKENS} tokens`).max(100_000),
  bankCode: z.string().regex(/^\d{3,6}$/, "Invalid bank"),
  accountNumber: z.string().regex(/^\d{10}$/, "A Nigerian account number is 10 digits"),
});

export interface WithdrawalDeps {
  kora: KoraClient;
  notificationUrl?: string;
}

// failureReason can hold Kora's raw error text: it is for our logs and operators, and routes must not show it to users
export const publicWithdrawalSelect = {
  id: true,
  status: true,
  amountKobo: true,
  payoutCurrency: true,
  payoutAmount: true,
  destinationName: true,
  failureReason: true,
  createdAt: true,
} as const;

const OPEN_STATUSES = ["PROCESSING", "NEEDS_REVIEW"] as const;

async function lookUpAccountName(kora: KoraClient, bankCode: string, accountNumber: string): Promise<string> {
  try {
    return (await resolveBankAccount(kora, { bankCode, accountNumber })).accountName;
  } catch (error) {
    // Only "that account does not exist" counts as a user mistake: a bad Kora key or outage must not look like one
    if (error instanceof KoraApiError && [400, 404, 422].includes(error.status)) {
      throw new WithdrawalError("ACCOUNT_NOT_FOUND");
    }
    throw error;
  }
}

export async function requestWithdrawal(db: Db, deps: WithdrawalDeps, user: { id: string }, input: unknown) {
  const parsed = withdrawalInputSchema.safeParse(input);
  if (!parsed.success) throw new WithdrawalError("INVALID_INPUT", parsed.error.issues.map((issue) => issue.message));
  const { identityId, tokens, bankCode, accountNumber } = parsed.data;

  const account = await db.user.findUnique({
    where: { id: user.id },
    select: { email: true, kycVerifiedAt: true, kycFullName: true },
  });
  if (!account?.kycVerifiedAt || !account.kycFullName) throw new WithdrawalError("KYC_REQUIRED");

  const identity = await db.socialIdentity.findFirst({ where: { id: identityId, userId: user.id } });
  if (!identity) throw new WithdrawalError("IDENTITY_NOT_FOUND");

  const amountKobo = tokensToKobo(tokens);
  // A quick early check so we don't call Kora for nothing. The debit below is the real guard.
  if (identity.balanceKobo < amountKobo) throw new WithdrawalError("INSUFFICIENT_BALANCE");
  await enforceWithdrawalLimit(db, user.id, amountKobo);
  await enforceNotFrozen(db, identity.id);
  await enforceFundraiserLock(db, identity.id, amountKobo);

  const accountName = await lookUpAccountName(deps.kora, bankCode, accountNumber);
  if (!namesMatch(account.kycFullName, accountName)) throw new WithdrawalError("NAME_MISMATCH");

  const payoutReference = `2kay_wd_${randomBytes(12).toString("hex")}`;

  // Record the withdrawal and take the money in ONE step. If the balance is too low, neither happens.
  const withdrawal = await db.$transaction(async (tx) => {
    await enforceWithdrawalLimitLocked(tx, user.id, amountKobo);
    await enforceNotFrozen(tx, identity.id);
    await enforceFundraiserLock(tx, identity.id, amountKobo);
    const created = await tx.withdrawal.create({
      data: {
        amountKobo,
        status: "PROCESSING", // from here on, the money is held and a payout is in flight
        payoutCurrency: "NGN",
        payoutAmount: amountKobo,
        destinationType: "bank_account",
        destinationCode: bankCode,
        destinationAccount: accountNumber,
        destinationName: accountName,
        payoutReference,
        userId: user.id,
        identityId: identity.id,
      },
    });

    try {
      await postDebit(tx, {
        identityId: identity.id,
        amountKobo,
        type: "WITHDRAWAL_DEBIT",
        refId: created.id,
        idempotencyKey: `withdrawal:${created.id}:debit`,
      });
    } catch (error) {
      if (error instanceof InsufficientBalanceError) throw new WithdrawalError("INSUFFICIENT_BALANCE");
      throw error;
    }

    return created;
  });

  await recordWithdrawalFlags(db, withdrawal);

  await attemptPayout(db, deps, withdrawal.id, {
    reference: payoutReference,
    amountKobo,
    bankCode,
    accountNumber,
    accountName,
    email: account.email,
  });

  return db.withdrawal.findUniqueOrThrow({ where: { id: withdrawal.id }, select: publicWithdrawalSelect });
}

async function attemptPayout(
  db: Db,
  deps: WithdrawalDeps,
  withdrawalId: string,
  payout: { reference: string; amountKobo: number; bankCode: string; accountNumber: string; accountName: string; email: string }
) {
  let submission: PayoutSubmission;
  try {
    submission = await submitPayout(deps.kora, {
      reference: payout.reference,
      amount: payout.amountKobo / 100,
      currency: "NGN",
      bankCode: payout.bankCode,
      accountNumber: payout.accountNumber,
      customerName: payout.accountName,
      customerEmail: payout.email,
      narration: "2kay withdrawal",
      notificationUrl: deps.notificationUrl,
    });
  } catch (error) {
    // Something unexpected. We cannot know whether money moved, so we hold it: never refund on a guess.
    console.error(`[withdrawal ${withdrawalId}] payout attempt failed unexpectedly:`, error);
    return;
  }

  await applyPayoutSubmission(db, withdrawalId, submission);
}

// What to do with Kora's answer to a payout request. Shared by every kind of withdrawal.
export async function applyPayoutSubmission(db: Db, withdrawalId: string, submission: PayoutSubmission) {
  if (submission.kind === "rejected") {
    await failWithdrawal(db, withdrawalId, submission.message);
  } else if (submission.kind === "submitted") {
    if (submission.status === "success") await markWithdrawalPaid(db, withdrawalId);
    else if (submission.status === "failed") await failWithdrawal(db, withdrawalId, "Kora reported the payout failed");
  }
  // "uncertain", or still processing: the money stays held until settleWithdrawal finds out
}

// Marks a withdrawal paid. Returns false if it was not open (already settled).
export async function markWithdrawalPaid(db: Db, withdrawalId: string): Promise<boolean> {
  const { count } = await db.withdrawal.updateMany({
    where: { id: withdrawalId, status: { in: [...OPEN_STATUSES] } },
    data: { status: "PAID" },
  });
  return count === 1;
}

// Marks a withdrawal failed and returns the money, exactly once. A paid withdrawal can never be refunded.
export async function failWithdrawal(db: Db, withdrawalId: string, reason: string): Promise<boolean> {
  return db.$transaction(async (tx) => {
    const { count } = await tx.withdrawal.updateMany({
      where: { id: withdrawalId, status: { in: [...OPEN_STATUSES] } },
      data: { status: "FAILED", failureReason: reason.slice(0, 200) },
    });
    if (count === 0) return false;

    const withdrawal = await tx.withdrawal.findUniqueOrThrow({ where: { id: withdrawalId } });
    await postCredit(tx, {
      identityId: withdrawal.identityId,
      amountKobo: withdrawal.amountKobo,
      type: "WITHDRAWAL_REFUND",
      refId: withdrawal.id,
      idempotencyKey: `withdrawal:${withdrawal.id}:refund`,
    });
    return true;
  });
}

// Holds the money and hands the withdrawal to a human, for cases we cannot safely resolve alone
export async function flagForReview(db: Db, withdrawalId: string, reason: string): Promise<boolean> {
  const { count } = await db.withdrawal.updateMany({
    where: { id: withdrawalId, status: "PROCESSING" },
    data: { status: "NEEDS_REVIEW", failureReason: reason.slice(0, 200) },
  });
  return count === 1;
}

export type SettleOutcome = "paid" | "refunded" | "unconfirmed" | "already_final" | "not_found";

// Asks Kora what became of a payout and finishes the job. Safe to call any number of times, at any moment.
export async function settleWithdrawal(db: Db, kora: KoraClient, payoutReference: string): Promise<SettleOutcome> {
  const withdrawal = await db.withdrawal.findUnique({ where: { payoutReference } });
  if (!withdrawal) return "not_found";
  if (withdrawal.status === "PAID" || withdrawal.status === "FAILED") return "already_final";

  let status;
  try {
    status = await verifyPayout(kora, payoutReference);
  } catch {
    return "unconfirmed"; // Kora could not answer: try again later
  }

  if (status === "success") return (await markWithdrawalPaid(db, withdrawal.id)) ? "paid" : "already_final";

  if (status === "failed") {
    return (await failWithdrawal(db, withdrawal.id, "Kora reported the payout failed")) ? "refunded" : "already_final";
  }

  return "unconfirmed"; // still processing, or an answer we don't recognise: keep holding the money
}

// Withdrawals stuck in PROCESSING for too long are flagged for a human. The money stays held,
// and a later answer from Kora can still settle them.
export async function flagStaleWithdrawals(db: Db, olderThanMs: number, now: Date = new Date()): Promise<number> {
  const { count } = await db.withdrawal.updateMany({
    where: { status: "PROCESSING", updatedAt: { lt: new Date(now.getTime() - olderThanMs) } },
    data: { status: "NEEDS_REVIEW" },
  });
  return count;
}
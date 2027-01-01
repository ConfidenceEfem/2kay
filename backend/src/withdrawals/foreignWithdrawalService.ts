import { randomBytes } from "node:crypto";
import { z } from "zod";
import type { Db } from "../db/client.js";
import { tokensToKobo } from "../gifts/money.js";
import { isDefiniteRejection } from "../kora/payout.js";
import { PaymentProviderError } from "../payments/errors.js";
import { asPayouts } from "../payments/payouts.js";
import type { PayoutsSource } from "../payments/payouts.js";
import { InsufficientBalanceError, isUniqueViolation, postDebit } from "../ledger/ledgerService.js";
import { enforceFundraiserLock } from "../limits/fundraiserLock.js";
import { recordWithdrawalFlags } from "../review/recordFlags.js";
import { enforceNotFrozen } from "../review/freeze.js";
import { enforceWithdrawalLimit, enforceWithdrawalLimitLocked } from "../limits/withdrawalLimits.js";
import { FOREIGN_PAYOUTS, MAX_FOREIGN_WITHDRAWAL_TOKENS, isForeignCurrency } from "./foreignCurrencies.js";
import { signQuote, verifyQuote } from "./quoteToken.js";
import {
  MIN_WITHDRAWAL_TOKENS,
  WithdrawalError,
  applyPayoutSubmission,
  failWithdrawal,
  flagForReview,
  publicWithdrawalSelect,
} from "./withdrawalService.js";

export interface ForeignDeps {
  kora: PayoutsSource; // Kora's client, or any other payout provider
  jwtSecret: string;
  notificationUrl?: string;
  now?: () => Date; // injectable so tests can move the clock
}

const quoteInputSchema = z.object({
  identityId: z.string().min(1),
  tokens: z
    .number()
    .int()
    .min(MIN_WITHDRAWAL_TOKENS, `The minimum withdrawal is ${MIN_WITHDRAWAL_TOKENS} tokens`)
    .max(MAX_FOREIGN_WITHDRAWAL_TOKENS, `You can withdraw up to ${MAX_FOREIGN_WITHDRAWAL_TOKENS} tokens at a time in another currency`),
  currency: z.string(),
});

const confirmInputSchema = z.object({
  quoteToken: z.string().min(1),
  operator: z.string().min(1),
  mobileNumber: z.string().regex(/^\d{8,15}$/, "Enter the mobile number with its country code, digits only"),
});

const nowFrom = (deps: ForeignDeps) => (deps.now ?? (() => new Date()))();

async function loadVerifiedAccount(db: Db, userId: string) {
  const account = await db.user.findUnique({
    where: { id: userId },
    select: { email: true, kycVerifiedAt: true, kycFullName: true },
  });
  if (!account?.kycVerifiedAt || !account.kycFullName) throw new WithdrawalError("KYC_REQUIRED");
  return { email: account.email, fullName: account.kycFullName };
}

async function loadOwnIdentity(db: Db, userId: string, identityId: string) {
  const identity = await db.socialIdentity.findFirst({ where: { id: identityId, userId } });
  if (!identity) throw new WithdrawalError("IDENTITY_NOT_FOUND");
  return identity;
}

// Step 1: a live price. Nothing is taken from the balance yet.
export async function quoteForeignWithdrawal(db: Db, deps: ForeignDeps, user: { id: string }, input: unknown) {
  const parsed = quoteInputSchema.safeParse(input);
  if (!parsed.success) throw new WithdrawalError("INVALID_INPUT", parsed.error.issues.map((issue) => issue.message));
  const { identityId, tokens, currency } = parsed.data;

  if (!isForeignCurrency(currency)) throw new WithdrawalError("CURRENCY_NOT_SUPPORTED");

  await loadVerifiedAccount(db, user.id);
  const identity = await loadOwnIdentity(db, user.id, identityId);

  const amountKobo = tokensToKobo(tokens);
  if (identity.balanceKobo < amountKobo) throw new WithdrawalError("INSUFFICIENT_BALANCE");
  await enforceWithdrawalLimit(db, user.id, amountKobo); // no point quoting a withdrawal that would be refused
  await enforceNotFrozen(db, identity.id);
  await enforceFundraiserLock(db, identity.id, amountKobo);

  const quote = await asPayouts(deps.kora).quote(
    { toCurrency: currency, amountKobo, reference: `2kay_q_${randomBytes(8).toString("hex")}` },
    nowFrom(deps)
  );

  const minimum = FOREIGN_PAYOUTS[currency].minAmount;
  if (quote.toAmount < minimum) {
    throw new WithdrawalError("INVALID_INPUT", [`The smallest ${currency} payout is ${minimum}. Try a larger amount.`]);
  }

  const { token } = signQuote(
    {
      userId: user.id,
      identityId,
      tokens,
      currency,
      rateReference: quote.rateReference,
      rate: quote.rate,
      toAmount: quote.toAmount,
      expiresAt: quote.expiresAt,
    },
    deps.jwtSecret
  );

  return {
    quoteToken: token,
    currency,
    tokens,
    amountKobo,
    rate: quote.rate,
    toAmount: Math.floor(quote.toAmount * 100) / 100,
    expiresAt: quote.expiresAt,
  };
}

// Step 2: the person accepted the quote. Take the money, convert, pay out.
export async function confirmForeignWithdrawal(db: Db, deps: ForeignDeps, user: { id: string }, input: unknown) {
  const parsed = confirmInputSchema.safeParse(input);
  if (!parsed.success) throw new WithdrawalError("INVALID_INPUT", parsed.error.issues.map((issue) => issue.message));
  const { quoteToken, operator, mobileNumber } = parsed.data;

  const verified = verifyQuote(quoteToken, deps.jwtSecret, nowFrom(deps));
  if (!verified.ok) throw new WithdrawalError(verified.reason === "EXPIRED" ? "QUOTE_EXPIRED" : "QUOTE_INVALID");

  const claims = verified.claims;
  if (claims.userId !== user.id || !isForeignCurrency(claims.currency)) throw new WithdrawalError("QUOTE_INVALID");

  const destination = FOREIGN_PAYOUTS[claims.currency];
  const problems: string[] = [];
  if (!(destination.operators as readonly string[]).includes(operator)) problems.push("Choose a supported mobile money provider");
  if (!destination.numberPattern.test(mobileNumber)) {
    problems.push(`A ${destination.country} number looks like ${destination.numberExample}`);
  }
  if (problems.length > 0) throw new WithdrawalError("INVALID_INPUT", problems);

  const account = await loadVerifiedAccount(db, user.id);
  await loadOwnIdentity(db, user.id, claims.identityId);

  const amountKobo = tokensToKobo(claims.tokens);
  // The quote id doubles as the payout reference: a quote can only ever create one withdrawal
  const payoutReference = `2kay_wd_${claims.quoteId}`;

  const withdrawal = await db.$transaction(async (tx) => {
    await enforceWithdrawalLimitLocked(tx, user.id, amountKobo);
    await enforceNotFrozen(tx, claims.identityId);
    await enforceFundraiserLock(tx, claims.identityId, amountKobo);
    let created;
    try {
      created = await tx.withdrawal.create({
        data: {
          amountKobo,
          status: "PROCESSING",
          payoutCurrency: claims.currency,
          fxRate: claims.rate,
          destinationType: "mobile_money",
          destinationCode: operator,
          destinationAccount: mobileNumber,
          payoutReference,
          userId: user.id,
          identityId: claims.identityId,
        },
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new WithdrawalError("QUOTE_USED");
      throw error;
    }

    try {
      await postDebit(tx, {
        identityId: claims.identityId,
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

  const finish = () => db.withdrawal.findUniqueOrThrow({ where: { id: withdrawal.id }, select: publicWithdrawalSelect });

  // Convert the naira at the quoted rate
  let convertedAmount: number;
  try {
    const conversion = await asPayouts(deps.kora).convert(
      {
        quote: {
          rateReference: claims.rateReference,
          rate: claims.rate,
          toAmount: claims.toAmount,
          expiresAt: claims.expiresAt,
        },
        toCurrency: claims.currency,
        amountKobo,
        customerName: account.fullName,
        customerEmail: account.email,
        narration: "2kay withdrawal",
      },
      nowFrom(deps)
    );

    convertedAmount = Math.floor(conversion.convertedAmount * 100) / 100; // never more than what landed
    await db.withdrawal.update({
      where: { id: withdrawal.id },
      data: { conversionReference: conversion.reference, payoutAmount: Math.round(convertedAmount * 100) },
    });
  } catch (error) {
    if (error instanceof Error && error.message === "QUOTE_EXPIRED") {
      // The rate lapsed before we could use it. Nothing was converted, so the money goes back.
      await failWithdrawal(db, withdrawal.id, "The quote expired before the conversion");
    } else if (error instanceof PaymentProviderError && isDefiniteRejection(error)) {
      await failWithdrawal(db, withdrawal.id, `Conversion refused: ${error.message}`);
    } else {
      // We cannot tell whether the naira was converted, and Kora only gives us a conversion reference
      // on success, so there is nothing to look up. Hold the money and hand it to a person.
      console.error(`[withdrawal ${withdrawal.id}] conversion outcome unknown:`, error);
      await flagForReview(db, withdrawal.id, "Conversion outcome unknown");
    }
    return finish();
  }

  // Pay out the converted money
  try {
    const submission = await asPayouts(deps.kora).submit({
      reference: payoutReference,
      amount: convertedAmount,
      currency: claims.currency,
      mobileMoney: { operator, number: mobileNumber },
      customerName: account.fullName,
      customerEmail: account.email,
      narration: "2kay withdrawal",
      notificationUrl: deps.notificationUrl,
    });
    await applyPayoutSubmission(db, withdrawal.id, submission);
  } catch (error) {
    // Unexpected: we cannot know whether money moved, so we hold it
    console.error(`[withdrawal ${withdrawal.id}] payout attempt failed unexpectedly:`, error);
  }

  return finish();
}
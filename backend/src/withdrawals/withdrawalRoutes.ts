import { Router } from "express";
import type { NextFunction, Response } from "express";
import { getUserId, requireAuth } from "../auth/authMiddleware.js";
import type { TokenOptions } from "../auth/token.js";
import type { Db } from "../db/client.js";
import { sendError } from "../http/errors.js";
import { PIN_ERRORS } from "../pin/pinRoutes.js";
import { PinError, verifyPin } from "../pin/pinService.js";
import { PaymentProviderError } from "../payments/errors.js";
import type { PayoutsSource } from "../payments/payouts.js";
import { FOREIGN_PAYOUTS, MAX_FOREIGN_WITHDRAWAL_TOKENS } from "./foreignCurrencies.js";
import { confirmForeignWithdrawal, quoteForeignWithdrawal } from "./foreignWithdrawalService.js";
import { MIN_WITHDRAWAL_TOKENS, WithdrawalError, requestWithdrawal, settleWithdrawal } from "./withdrawalService.js";
import type { WithdrawalErrorCode } from "./withdrawalService.js";

export interface WithdrawalRouterDeps {
  db: Db;
  kora: PayoutsSource;
  jwt: TokenOptions;
  notificationUrl: string;
  requirePin?: boolean; // money only leaves with the right PIN (switched off only in older tests)
}

const ERRORS: Record<WithdrawalErrorCode, { status: number; message: string }> = {
  INVALID_INPUT: { status: 400, message: "Please check the details you entered" },
  KYC_REQUIRED: { status: 403, message: "Please verify your identity before withdrawing" },
  LIMIT_EXCEEDED: { status: 403, message: "This is above your withdrawal limit" },
  IDENTITY_FROZEN: { status: 403, message: "Withdrawals from this handle are on hold. Please contact support." },
  FUNDS_LOCKED: { status: 403, message: "Fundraiser money is held until the fundraiser ends" },
  IDENTITY_NOT_FOUND: { status: 404, message: "That account was not found" },
  ACCOUNT_NOT_FOUND: { status: 422, message: "We couldn't find that bank account" },
  NAME_MISMATCH: { status: 422, message: "The bank account name must match your verified name" },
  INSUFFICIENT_BALANCE: { status: 409, message: "Your balance is too low for this withdrawal" },
  CURRENCY_NOT_SUPPORTED: { status: 400, message: "We can't pay out in that currency yet" },
  QUOTE_INVALID: { status: 400, message: "That quote is not valid. Please get a new one." },
  QUOTE_EXPIRED: { status: 409, message: "That quote has expired. Please get a new one." },
  QUOTE_USED: { status: 409, message: "That quote was already used." },
};

// Account numbers, Kora's references and failure reasons (which can hold Kora's raw error text) never leave the server
const publicSelect = {
  id: true,
  status: true,
  amountKobo: true,
  payoutCurrency: true,
  payoutAmount: true,
  destinationName: true,
  createdAt: true,
} as const;



function sendFailure(error: unknown, res: Response, next: NextFunction) {
    if (error instanceof PinError) {
    const { status, message } = PIN_ERRORS[error.code]!;
    sendError(res, status, error.code, message);
    return;
  }
  if (error instanceof WithdrawalError) {
    const { status, message } = ERRORS[error.code];
    sendError(res, status, error.code, message, error.issues);
    return;
  }

  if (error instanceof PaymentProviderError) {
    // Only steps before any money is taken can fail this way
    console.error(`[withdrawals] provider error before payout (provider status ${error.status})`);
    sendError(
      res,
      502,
      "PAYMENT_PROVIDER_ERROR",
      "We couldn't process that right now. Your balance has not been changed."
    );
    return;
  }

  next(error);
}

export function createWithdrawalRouter({ db, kora, jwt, notificationUrl, requirePin = false }: WithdrawalRouterDeps): Router {
  const router = Router();
  const foreignDeps = { kora, jwtSecret: jwt.secret, notificationUrl };

  router.use(requireAuth(jwt.secret));

  // What the withdrawal form needs to know: where money can go, and the limits
  router.get("/options", (_req, res) => {
    res.json({
      minTokens: MIN_WITHDRAWAL_TOKENS,
      foreign: {
        maxTokens: MAX_FOREIGN_WITHDRAWAL_TOKENS,
        currencies: Object.entries(FOREIGN_PAYOUTS).map(([code, details]) => ({
          code,
          country: details.country,
          operators: details.operators,
          minAmount: details.minAmount,
          numberExample: details.numberExample,
        })),
      },
    });
  });

  router.post("/quote", async (req, res, next) => {
    try {
      const quote = await quoteForeignWithdrawal(db, foreignDeps, { id: getUserId(res) }, req.body);
      res.json({ quote });
    } catch (error) {
      sendFailure(error, res, next);
    }
  });

  // With a quote token it is a foreign withdrawal; without one, a bank transfer in naira
  router.post("/", async (req, res, next) => {
    try {
        const user = { id: getUserId(res) };
      const { pin, ...body } = (req.body ?? {}) as Record<string, unknown>;

      // The PIN is checked before anything else happens
      if (requirePin) await verifyPin(db, user.id, pin);

      const isForeign = typeof body.quoteToken === "string";

      const withdrawal = isForeign
        ? await confirmForeignWithdrawal(db, foreignDeps, user, body)
        : await requestWithdrawal(db, { kora, notificationUrl }, user, body);
      // failureReason can hold Kora's raw error text: it stays on the server
      const { failureReason: _hidden, ...visible } = withdrawal;
      res.status(201).json({ withdrawal: visible });
    } catch (error) {
      sendFailure(error, res, next);
    }
  });

  router.get("/", async (_req, res, next) => {
    try {
      const withdrawals = await db.withdrawal.findMany({
        where: { userId: getUserId(res) },
        orderBy: { createdAt: "desc" },
        take: 50,
        select: publicSelect,
      });
      res.json({ withdrawals });
    } catch (error) {
      next(error);
    }
  });

  // Viewing an open withdrawal asks Kora what became of it, so a lost webhook never leaves it stuck
  router.get("/:id", async (req, res, next) => {
    try {
      const where = { id: String(req.params.id), userId: getUserId(res) };
      const read = () => db.withdrawal.findFirst({ where, select: { ...publicSelect, payoutReference: true } });

      let withdrawal = await read();
      if (!withdrawal) {
        sendError(res, 404, "NOT_FOUND", "Withdrawal not found");
        return;
      }

      if (withdrawal.status === "PROCESSING" || withdrawal.status === "NEEDS_REVIEW") {
        try {
          await settleWithdrawal(db, kora, withdrawal.payoutReference);
          withdrawal = (await read()) ?? withdrawal;
        } catch {
          // Kora could not answer: the withdrawal simply stays as it is
        }
      }

      const { payoutReference: _internal, ...visible } = withdrawal;
      res.json({ withdrawal: visible });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
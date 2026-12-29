import type { Prisma } from "../generated/prisma/client.js";

// Callers wrap these functions in a transaction so several changes
// (for example "mark gift paid" + "credit balance") succeed or fail together.
// postDebit relies on that: if the balance is too low it throws, and the transaction
// rolls back the entry it just claimed.
export type Tx = Prisma.TransactionClient;

export class InsufficientBalanceError extends Error {
  constructor() {
    super("INSUFFICIENT_BALANCE");
    this.name = "InsufficientBalanceError";
  }
}

export interface CreditPosting {
  identityId: string;
  amountKobo: number;
  type: "GIFT_CREDIT" | "WITHDRAWAL_REFUND";
  refId: string;
  idempotencyKey: string;
}

export interface DebitPosting {
  identityId: string;
  amountKobo: number;
  type: "WITHDRAWAL_DEBIT" | "GIFT_REFUND";
  refId: string;
  idempotencyKey: string;
}

export interface PostingResult {
  applied: boolean; // false means this idempotency key was already used
  balanceKobo: number;
}

export function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === "P2002";
}

function assertPositiveInteger(amountKobo: number) {
  if (!Number.isInteger(amountKobo) || amountKobo <= 0) {
    throw new Error("INVALID_AMOUNT");
  }
}

// Claims the idempotency key by inserting the ledger entry. If the key already exists
// (even from a request still in progress), the database skips the insert and we get false.
// This is a normal outcome, not an error, so duplicate requests are safe at any timing.
async function claimKey(
  tx: Tx,
  posting: { identityId: string; type: CreditPosting["type"] | DebitPosting["type"]; refId: string; idempotencyKey: string },
  signedAmountKobo: number
): Promise<boolean> {
  const { count } = await tx.ledgerEntry.createMany({
    data: [
      {
        identityId: posting.identityId,
        type: posting.type,
        amountKobo: signedAmountKobo,
        balanceAfterKobo: 0, // filled in once the balance has moved
        refId: posting.refId,
        idempotencyKey: posting.idempotencyKey,
      },
    ],
    skipDuplicates: true,
  });

  return count === 1;
}

async function alreadyPosted(tx: Tx, idempotencyKey: string): Promise<PostingResult> {
  const entry = await tx.ledgerEntry.findUniqueOrThrow({ where: { idempotencyKey } });
  const identity = await tx.socialIdentity.findUniqueOrThrow({ where: { id: entry.identityId } });
  return { applied: false, balanceKobo: identity.balanceKobo };
}

export async function postCredit(tx: Tx, posting: CreditPosting): Promise<PostingResult> {
  assertPositiveInteger(posting.amountKobo);

  if (!(await claimKey(tx, posting, posting.amountKobo))) {
    return alreadyPosted(tx, posting.idempotencyKey);
  }

  const updated = await tx.socialIdentity.update({
    where: { id: posting.identityId },
    data: { balanceKobo: { increment: posting.amountKobo } },
  });

  await tx.ledgerEntry.update({
    where: { idempotencyKey: posting.idempotencyKey },
    data: { balanceAfterKobo: updated.balanceKobo },
  });

  return { applied: true, balanceKobo: updated.balanceKobo };
}

export async function postDebit(tx: Tx, posting: DebitPosting): Promise<PostingResult> {
  assertPositiveInteger(posting.amountKobo);

  if (!(await claimKey(tx, posting, -posting.amountKobo))) {
    return alreadyPosted(tx, posting.idempotencyKey);
  }

  // Check and subtract in ONE step, so two simultaneous debits can't both pass
  const { count } = await tx.socialIdentity.updateMany({
    where: { id: posting.identityId, balanceKobo: { gte: posting.amountKobo } },
    data: { balanceKobo: { decrement: posting.amountKobo } },
  });

  if (count === 0) throw new InsufficientBalanceError();

  const identity = await tx.socialIdentity.findUniqueOrThrow({ where: { id: posting.identityId } });

  await tx.ledgerEntry.update({
    where: { idempotencyKey: posting.idempotencyKey },
    data: { balanceAfterKobo: identity.balanceKobo },
  });

  return { applied: true, balanceKobo: identity.balanceKobo };
}

// Reconciliation: the stored balance must equal the sum of all ledger entries
export async function verifyIdentityLedger(tx: Tx, identityId: string) {
  const identity = await tx.socialIdentity.findUniqueOrThrow({ where: { id: identityId } });
  const sum = await tx.ledgerEntry.aggregate({
    where: { identityId },
    _sum: { amountKobo: true },
  });
  const ledgerSumKobo = sum._sum.amountKobo ?? 0;

  return {
    balanceKobo: identity.balanceKobo,
    ledgerSumKobo,
    consistent: identity.balanceKobo === ledgerSumKobo,
  };
}
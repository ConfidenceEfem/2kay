import type { Db } from "../db/client.js";
import type { PayoutsSource } from "../payments/payouts.js";
import { flagStaleWithdrawals, settleWithdrawal } from "./withdrawalService.js";

export interface ReconcileOptions {
  staleAfterMs: number; // open this long: flag for a human
  minAgeMs?: number; // skip very new withdrawals, whose payout request may still be in flight
  batchSize?: number;
  now?: Date;
}

export interface ReconcileResult {
  checked: number;
  paid: number;
  refunded: number;
  flagged: number;
}

// Asks Kora about every withdrawal still open, so a lost webhook never leaves money stuck
export async function reconcileWithdrawals(db: Db, kora: PayoutsSource, options: ReconcileOptions): Promise<ReconcileResult> {
  const now = options.now ?? new Date();
  const minAgeMs = options.minAgeMs ?? 30_000;

  const open = await db.withdrawal.findMany({
    where: {
      status: { in: ["PROCESSING", "NEEDS_REVIEW"] },
      createdAt: { lt: new Date(now.getTime() - minAgeMs) },
    },
    orderBy: { createdAt: "asc" },
    take: options.batchSize ?? 50,
    select: { payoutReference: true },
  });

  const result: ReconcileResult = { checked: open.length, paid: 0, refunded: 0, flagged: 0 };

  for (const { payoutReference } of open) {
    const outcome = await settleWithdrawal(db, kora, payoutReference);
    if (outcome === "paid") result.paid += 1;
    if (outcome === "refunded") result.refunded += 1;
  }

  result.flagged = await flagStaleWithdrawals(db, options.staleAfterMs, now);
  return result;
}

// Runs a job on a timer. A slow run is never overlapped by the next one, and a failure never stops the timer.
export function startReconciler(run: () => Promise<unknown>, intervalMs: number): () => void {
  let running = false;

  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await run();
    } catch (error) {
      console.error("[reconciler] run failed:", error);
    } finally {
      running = false;
    }
  }, intervalMs);

  timer.unref?.(); // never keeps the process alive on its own

  return () => clearInterval(timer);
}
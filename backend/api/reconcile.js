// Vercel Cron entry point: settles withdrawals whose payout answer or webhook never arrived
import { bootstrap } from "../dist/bootstrap.js";
import { reconcileWithdrawals } from "../dist/withdrawals/reconcile.js";

const { db, payouts } = bootstrap();

export default async function handler(req, res) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const result = await reconcileWithdrawals(db, payouts, { staleAfterMs: 60 * 60 * 1000 });
  res.status(200).json(result);
}
import "dotenv/config";
import { bootstrap } from "./bootstrap.js";
import { sweepUnclaimedGifts } from "./gifts/unclaimedRefunds.js";
import { reconcileWithdrawals, startReconciler } from "./withdrawals/reconcile.js";

const { env, db, payouts, app } = bootstrap();

app.listen(env.PORT, () => {
  console.log(`2kay API listening on port ${env.PORT}`);
});

// Every minute: settle withdrawals whose payout answer or webhook never arrived
startReconciler(() => reconcileWithdrawals(db, payouts, { staleAfterMs: 60 * 60 * 1000 }), 60_000);
startReconciler(() => sweepUnclaimedGifts(db), 60 * 60 * 1000); // hourly
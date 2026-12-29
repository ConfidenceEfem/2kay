import type { Tx } from "../ledger/ledgerService.js";
import { WithdrawalError } from "../withdrawals/withdrawalService.js";

// A frozen handle keeps its balance and can still receive gifts, but nothing can leave it.
export async function enforceNotFrozen(db: Pick<Tx, "socialIdentity">, identityId: string): Promise<void> {
  const identity = await db.socialIdentity.findUnique({ where: { id: identityId }, select: { frozenAt: true } });
  if (identity?.frozenAt) throw new WithdrawalError("IDENTITY_FROZEN");
}
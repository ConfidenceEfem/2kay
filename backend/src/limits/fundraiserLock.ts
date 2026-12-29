import type { Tx } from "../ledger/ledgerService.js";
import { WithdrawalError } from "../withdrawals/withdrawalService.js";

type LockDb = Pick<Tx, "socialIdentity" | "campaign" | "gift">;

const naira = (kobo: number) => `₦${(kobo / 100).toLocaleString("en-NG")}`;
const day = (d: Date) => d.toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Lagos" });

// Money raised for a fundraiser stays put until the fundraiser's end date, so the people giving
// can see it is still there. Everything else on the handle can be withdrawn as usual.
// Ending a fundraiser early stops new gifts but does not release the money.
export async function lockedFundraiserKobo(db: LockDb, identityId: string, now: Date = new Date()) {
  const active = await db.campaign.findMany({
    where: { identityId, endsAt: { gt: now } },
    select: { id: true, title: true, endsAt: true },
    orderBy: { endsAt: "asc" },
  });
  if (active.length === 0) return { lockedKobo: 0, active: [] };

  const { _sum } = await db.gift.aggregate({
    where: { campaignId: { in: active.map((c) => c.id) }, status: "FUNDED" },
    _sum: { amountKobo: true },
  });
  return { lockedKobo: _sum.amountKobo ?? 0, active };
}

// Throws FUNDS_LOCKED if this withdrawal would dip into money still held for a running fundraiser.
export async function enforceFundraiserLock(db: LockDb, identityId: string, amountKobo: number, now: Date = new Date()): Promise<void> {
  const { lockedKobo, active } = await lockedFundraiserKobo(db, identityId, now);
  if (lockedKobo === 0) return;

  const identity = await db.socialIdentity.findUnique({ where: { id: identityId }, select: { balanceKobo: true } });
  const free = Math.max(0, (identity?.balanceKobo ?? 0) - lockedKobo);
  if (amountKobo <= free) return;

  const first = active[0];
  const what = active.length === 1 ? `your fundraiser "${first.title}"` : `your ${active.length} running fundraisers`;
  const until = first.endsAt ? ` until ${day(first.endsAt)}, when ${active.length === 1 ? "it ends" : "the first one ends"}` : "";
  const now_ = free > 0 ? ` You can withdraw up to ${naira(free)} now.` : "";
  throw new WithdrawalError("FUNDS_LOCKED", [`${naira(lockedKobo)} raised for ${what} is held${until}.${now_}`]);
}
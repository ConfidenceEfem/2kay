import type { Db } from "../db/client.js";
import type { ClaimPlatform } from "./provider.js";

export const CLAIM_TTL_MS = 10 * 60 * 1000; // a login must be finished within 10 minutes

export interface PendingClaimData {
  state: string;
  userId: string;
  identityId: string;
  platform: ClaimPlatform;
  codeVerifier?: string;
}

export async function savePendingClaim(db: Db, claim: PendingClaimData, now: Date = new Date()): Promise<void> {
  // Tidy up expired logins whenever a new one starts
  await db.pendingClaim.deleteMany({ where: { expiresAt: { lt: now } } });

  await db.pendingClaim.create({
    data: {
      state: claim.state,
      userId: claim.userId,
      identityId: claim.identityId,
      platform: claim.platform,
      codeVerifier: claim.codeVerifier ?? null,
      expiresAt: new Date(now.getTime() + CLAIM_TTL_MS),
    },
  });
}

// Returns the pending login and deletes it in the same step, so a state can be used only once,
// even if two requests arrive together. Unknown, used and expired states all return null.
export async function takePendingClaim(db: Db, state: string, now: Date = new Date()): Promise<PendingClaimData | null> {
  let row;
  try {
    row = await db.pendingClaim.delete({ where: { state } });
  } catch (error) {
    // P2025: there is no such row (unknown, or someone else just used it)
    if ((error as { code?: string }).code === "P2025") return null;
    throw error;
  }

  if (row.expiresAt < now) return null;

  return {
    state: row.state,
    userId: row.userId,
    identityId: row.identityId,
    platform: row.platform,
    codeVerifier: row.codeVerifier ?? undefined,
  };
}
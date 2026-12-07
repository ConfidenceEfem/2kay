import type { ClaimPlatform } from "../claims/provider.js";
import type { Db } from "../db/client.js";
import type { TelegramUser } from "../telegram/telegramAuth.js";

export class IdentityError extends Error {
  constructor(public readonly code: "IDENTITY_TAKEN") {
    super(code);
    this.name = "IdentityError";
  }
}

// An account the platform itself has just confirmed belongs to the person logging in
export interface VerifiedAccount {
  platform: ClaimPlatform;
  username: string;
  platformUserId: string;
}

// Links a verified platform account to a 2kay user, together with any balance already on the handle
export async function claimIdentity(db: Db, userId: string, account: VerifiedAccount) {
  const { platform, platformUserId } = account;
  const username = account.username.toLowerCase();

  return db.$transaction(async (tx) => {
    // Creates the handle if nobody has gifted to it yet. Atomic, so two claims can't both create it.
    const identity = await tx.socialIdentity.upsert({
      where: { platform_username: { platform, username } },
      create: { platform, username },
      update: {},
    });

    // This handle was verified before for a different platform account: the username was reused
    if (identity.platformUserId && identity.platformUserId !== platformUserId) throw new IdentityError("IDENTITY_TAKEN");

    // This platform account already belongs to someone else on 2kay
    const heldElsewhere = await tx.socialIdentity.findFirst({
      where: { platform, platformUserId, userId: { not: userId } },
    });
    if (heldElsewhere) throw new IdentityError("IDENTITY_TAKEN");

    // The condition makes this win-or-lose in one step: if someone else got there first, nothing changes
    const { count } = await tx.socialIdentity.updateMany({
      where: { id: identity.id, OR: [{ userId: null }, { userId }] },
      data: { userId, platformUserId, verifiedAt: identity.verifiedAt ?? new Date() },
    });
    if (count === 0) throw new IdentityError("IDENTITY_TAKEN");

    return tx.socialIdentity.findUniqueOrThrow({
      where: { id: identity.id },
      select: { id: true, platform: true, username: true, balanceKobo: true },
    });
  });
}

export function claimTelegramIdentity(db: Db, userId: string, telegram: TelegramUser) {
  return claimIdentity(db, userId, { platform: "TELEGRAM", username: telegram.username, platformUserId: telegram.id });
}

export async function listIdentities(db: Db, userId: string) {
  const identities = await db.socialIdentity.findMany({
    where: { userId },
    select: { id: true, platform: true, username: true, balanceKobo: true },
    orderBy: { username: "asc" },
  });

  return { identities, totalKobo: identities.reduce((sum, identity) => sum + identity.balanceKobo, 0) };
}
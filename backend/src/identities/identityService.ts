import type { Db } from "../db/client.js";
import type { TelegramUser } from "../telegram/telegramAuth.js";

export class IdentityError extends Error {
  constructor(public readonly code: "IDENTITY_TAKEN") {
    super(code);
    this.name = "IdentityError";
  }
}

// Links a verified Telegram account to a 2kay user, together with any balance already on the handle
export async function claimTelegramIdentity(db: Db, userId: string, telegram: TelegramUser) {
  return db.$transaction(async (tx) => {
    // Creates the handle if nobody has gifted to it yet. Atomic, so two claims can't both create it.
    const identity = await tx.socialIdentity.upsert({
      where: { platform_username: { platform: "TELEGRAM", username: telegram.username } },
      create: { platform: "TELEGRAM", username: telegram.username },
      update: {},
    });

    // This handle was verified before for a different Telegram account: the username was reused
    if (identity.platformUserId && identity.platformUserId !== telegram.id) throw new IdentityError("IDENTITY_TAKEN");

    // This Telegram account already belongs to someone else on 2kay
    const heldElsewhere = await tx.socialIdentity.findFirst({
      where: { platform: "TELEGRAM", platformUserId: telegram.id, userId: { not: userId } },
    });
    if (heldElsewhere) throw new IdentityError("IDENTITY_TAKEN");

    // The condition makes this win-or-lose in one step: if someone else got there first, nothing changes
    const { count } = await tx.socialIdentity.updateMany({
      where: { id: identity.id, OR: [{ userId: null }, { userId }] },
      data: { userId, platformUserId: telegram.id, verifiedAt: identity.verifiedAt ?? new Date() },
    });
    if (count === 0) throw new IdentityError("IDENTITY_TAKEN");

    return tx.socialIdentity.findUniqueOrThrow({
      where: { id: identity.id },
      select: { id: true, platform: true, username: true, balanceKobo: true },
    });
  });
}

export async function listIdentities(db: Db, userId: string) {
  const identities = await db.socialIdentity.findMany({
    where: { userId },
    select: { id: true, platform: true, username: true, balanceKobo: true },
    orderBy: { username: "asc" },
  });

  return { identities, totalKobo: identities.reduce((sum, identity) => sum + identity.balanceKobo, 0) };
}
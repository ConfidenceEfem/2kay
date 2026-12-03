import type { Db } from "../db/client.js";
import { bvnCheckSchema, verifyBvn } from "../kora/identity.js";
import type { KoraClient } from "../kora/koraClient.js";

export class KycError extends Error {
  constructor(
    public readonly code: "INVALID_INPUT" | "USER_NOT_FOUND",
    public readonly issues: string[] = []
  ) {
    super(code);
    this.name = "KycError";
  }
}

export type KycResult = { verified: true; fullName: string } | { verified: false };

// Checks the person's BVN with Kora, once. Only the verified name is saved: never the BVN.
export async function verifyUserKyc(db: Db, kora: KoraClient, userId: string, input: unknown): Promise<KycResult> {
  const parsed = bvnCheckSchema.safeParse(input);
  if (!parsed.success) throw new KycError("INVALID_INPUT", parsed.error.issues.map((issue) => issue.message));

  const user = await db.user.findUnique({ where: { id: userId }, select: { kycVerifiedAt: true, kycFullName: true } });
  if (!user) throw new KycError("USER_NOT_FOUND");

  // Already verified: no need to ask Kora (and pay for) the same check again
  if (user.kycVerifiedAt && user.kycFullName) return { verified: true, fullName: user.kycFullName };

  const result = await verifyBvn(kora, parsed.data);
  if (!result.verified) return { verified: false };

  await db.user.updateMany({
    where: { id: userId, kycVerifiedAt: null },
    data: { kycVerifiedAt: new Date(), kycFullName: result.fullName },
  });

  return { verified: true, fullName: result.fullName };
}
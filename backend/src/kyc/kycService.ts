import type { Db } from "../db/client.js";
import { bvnCheckSchema, ninCheckSchema, verifyBvn, verifyNin } from "../kora/identity.js";
import type { KoraClient } from "../kora/koraClient.js";
import { isUniqueViolation } from "../ledger/ledgerService.js";
import { hashIdentity } from "./identityHash.js";
import { namesMatch } from "./nameMatch.js";

export class KycError extends Error {
  constructor(
    public readonly code: "INVALID_INPUT" | "USER_NOT_FOUND" | "BVN_REQUIRED" | "IDENTITY_IN_USE" | "NOT_AVAILABLE",
    public readonly issues: string[] = []
  ) {
    super(code);
    this.name = "KycError";
  }
}

export type KycResult = { verified: true; fullName: string } | { verified: false };

// Checks the person's BVN with Kora, once. Only the verified name is saved: never the BVN.
export async function verifyUserKyc(db: Db, kora: KoraClient, userId: string, input: unknown, hashSecret?: string): Promise<KycResult> {
  const parsed = bvnCheckSchema.safeParse(input);
  if (!parsed.success) throw new KycError("INVALID_INPUT", parsed.error.issues.map((issue) => issue.message));

  const user = await db.user.findUnique({ where: { id: userId }, select: { kycVerifiedAt: true, kycFullName: true } });
  if (!user) throw new KycError("USER_NOT_FOUND");

  // Already verified: no need to ask Kora (and pay for) the same check again
  if (user.kycVerifiedAt && user.kycFullName) return { verified: true, fullName: user.kycFullName };

  const result = await verifyBvn(kora, parsed.data);
  if (!result.verified) return { verified: false };

  // One real person, one account: if this BVN already belongs to another account, stop here
  const bvnHash = hashSecret ? hashIdentity("bvn", parsed.data.bvn, hashSecret) : undefined;
  if (bvnHash) await assertNotUsedByAnother(db, { bvnHash }, userId);

  try {
    await db.user.updateMany({
      where: { id: userId, kycVerifiedAt: null },
      data: { kycVerifiedAt: new Date(), kycFullName: result.fullName, ...(bvnHash && { bvnHash }) },
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new KycError("IDENTITY_IN_USE"); // two accounts racing with the same BVN
    throw error;
  }

  return { verified: true, fullName: result.fullName };
}

async function assertNotUsedByAnother(db: Db, which: { bvnHash: string } | { ninHash: string }, userId: string) {
  const other = await db.user.findFirst({ where: { ...which, NOT: { id: userId } }, select: { id: true } });
  if (other) throw new KycError("IDENTITY_IN_USE");
}

export type NinOutcome =
  | { verified: true }
  | { verified: false; reason: "DETAILS_MISMATCH" | "SELFIE_MISMATCH" | "BVN_MISMATCH" };

// The second level of verification: NIN, plus a selfie compared with the photo on the NIN record.
// Needs the BVN check first. The name on the NIN must be the name already verified through the BVN,
// which ties the two records, and the selfie, to the same person. The NIN and the selfie are never saved.
export async function verifyUserNin(db: Db, kora: KoraClient, userId: string, input: unknown, hashSecret: string | undefined): Promise<NinOutcome> {
  if (!hashSecret) throw new KycError("NOT_AVAILABLE");

  const parsed = ninCheckSchema.safeParse(input);
  if (!parsed.success) throw new KycError("INVALID_INPUT", parsed.error.issues.map((issue) => issue.message));

  const user = await db.user.findUnique({ where: { id: userId }, select: { kycVerifiedAt: true, kycFullName: true, ninVerifiedAt: true } });
  if (!user) throw new KycError("USER_NOT_FOUND");
  if (!user.kycVerifiedAt || !user.kycFullName) throw new KycError("BVN_REQUIRED");
  if (user.ninVerifiedAt) return { verified: true };

  const result = await verifyNin(kora, parsed.data);
  if (!result.verified) return result;

  if (!namesMatch(user.kycFullName, result.fullName)) return { verified: false, reason: "BVN_MISMATCH" };

  const ninHash = hashIdentity("nin", parsed.data.nin, hashSecret);
  await assertNotUsedByAnother(db, { ninHash }, userId);

  try {
    await db.user.updateMany({ where: { id: userId, ninVerifiedAt: null }, data: { ninVerifiedAt: new Date(), ninHash } });
  } catch (error) {
    if (isUniqueViolation(error)) throw new KycError("IDENTITY_IN_USE");
    throw error;
  }

  return { verified: true };
}
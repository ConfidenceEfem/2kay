import { randomBytes } from "node:crypto";
import { z } from "zod";
import type { Db } from "../db/client.js";
import { IdentityError, claimIdentity } from "../identities/identityService.js";
import { savePendingClaim, takePendingClaim } from "./pendingClaims.js";
import { generatePkcePair } from "./pkce.js";
import { ClaimProviderError } from "./provider.js";
import type { ClaimPlatform, ClaimProvider } from "./provider.js";

export type ClaimProviders = Partial<Record<ClaimPlatform, ClaimProvider>>;

export type ClaimStartErrorCode = "INVALID_INPUT" | "PLATFORM_NOT_AVAILABLE" | "IDENTITY_TAKEN";

export class ClaimStartError extends Error {
  constructor(
    public readonly code: ClaimStartErrorCode,
    public readonly issues: string[] = []
  ) {
    super(code);
    this.name = "ClaimStartError";
  }
}

const startSchema = z.object({
  platform: z.enum(["TELEGRAM", "X", "TIKTOK"]),
  username: z
    .string()
    .trim()
    .transform((value) => value.replace(/^@/, "").toLowerCase())
    .pipe(z.string().regex(/^[a-z0-9_.]{1,32}$/, "Enter the handle you want to claim")),
});

// Step 1: the person says which handle they want. We hand back where to log in.
export async function startClaim(db: Db, providers: ClaimProviders, userId: string, input: unknown) {
  const parsed = startSchema.safeParse(input);
  if (!parsed.success) throw new ClaimStartError("INVALID_INPUT", parsed.error.issues.map((issue) => issue.message));
  const { platform, username } = parsed.data;

  const provider = providers[platform];
  if (!provider) throw new ClaimStartError("PLATFORM_NOT_AVAILABLE");

  const identity = await db.socialIdentity.upsert({
    where: { platform_username: { platform, username } },
    create: { platform, username },
    update: {},
  });
  if (identity.userId && identity.userId !== userId) throw new ClaimStartError("IDENTITY_TAKEN");

  const state = randomBytes(16).toString("hex");
  let authorizationUrl: string;
  let codeVerifier: string | undefined;

  if (provider.usesPkce) {
    const pkce = generatePkcePair();
    codeVerifier = pkce.codeVerifier;
    authorizationUrl = provider.buildAuthorizationUrl(state, pkce.codeChallenge);
  } else {
    authorizationUrl = provider.buildAuthorizationUrl(state);
  }

  await savePendingClaim(db, { state, userId, identityId: identity.id, platform, codeVerifier });

  return { authorizationUrl };
}

export type ClaimFailureReason =
  | "UNSUPPORTED_PLATFORM"
  | "EXPIRED"
  | "USERNAME_MISMATCH"
  | "NO_USERNAME"
  | "IDENTITY_TAKEN"
  | "VERIFICATION_FAILED";

export type FinishClaimResult =
  | { ok: true; platform: ClaimPlatform; username: string }
  | { ok: false; reason: ClaimFailureReason };

// Step 2: the platform sent the person back. Check everything, then attach the handle to the account that started it.
export async function finishClaim(
  db: Db,
  providers: ClaimProviders,
  callback: { platform: ClaimPlatform; code: string; state: string }
): Promise<FinishClaimResult> {
  const provider = providers[callback.platform];
  if (!provider) return { ok: false, reason: "UNSUPPORTED_PLATFORM" }; // the state is not used up

  // Single use: this removes the pending login, so replaying the same callback finds nothing
  const pending = await takePendingClaim(db, callback.state);
  if (!pending) return { ok: false, reason: "EXPIRED" };
  if (pending.platform !== callback.platform) return { ok: false, reason: "VERIFICATION_FAILED" };

  let account;
  try {
    account = await provider.completeLogin(callback.code, pending.codeVerifier);
  } catch (error) {
    if (error instanceof ClaimProviderError && error.code === "NO_USERNAME") return { ok: false, reason: "NO_USERNAME" };

    // The platform's wording stays in our log, never in the browser
    const detail = error instanceof ClaimProviderError ? error.detail : error instanceof Error ? error.message : "unknown";
    console.error(`[claims] ${callback.platform} login failed: ${detail}`);
    return { ok: false, reason: "VERIFICATION_FAILED" };
  }

  const identity = await db.socialIdentity.findUnique({ where: { id: pending.identityId } });
  if (!identity) return { ok: false, reason: "VERIFICATION_FAILED" };

  // They proved they own a different handle than the one they asked to claim
  if (account.username.toLowerCase() !== identity.username) return { ok: false, reason: "USERNAME_MISMATCH" };

  try {
    await claimIdentity(db, pending.userId, {
      platform: callback.platform,
      username: identity.username,
      platformUserId: account.platformUserId,
    });
  } catch (error) {
    if (error instanceof IdentityError) return { ok: false, reason: "IDENTITY_TAKEN" };
    throw error;
  }

  return { ok: true, platform: callback.platform, username: identity.username };
}
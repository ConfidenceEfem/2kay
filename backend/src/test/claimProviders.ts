import { vi } from "vitest";
import type { ClaimPlatform, ClaimProvider, ClaimedAccount } from "../claims/provider.js";

// A stand-in for X, TikTok or Telegram that either returns an account or throws
export function fakeProvider(platform: ClaimPlatform, outcome: ClaimedAccount | Error) {
  const completeLogin = vi.fn<ClaimProvider["completeLogin"]>(async () => {
    if (outcome instanceof Error) throw outcome;
    return outcome;
  });

  const provider: ClaimProvider = {
    platform,
    usesPkce: platform !== "TIKTOK",
    buildAuthorizationUrl: (state, codeChallenge) =>
      `https://login.example/${platform.toLowerCase()}?state=${state}${codeChallenge ? `&challenge=${codeChallenge}` : ""}`,
    completeLogin,
  };

  return { provider, completeLogin };
}

export const stateFrom = (authorizationUrl: string): string => new URL(authorizationUrl).searchParams.get("state")!;
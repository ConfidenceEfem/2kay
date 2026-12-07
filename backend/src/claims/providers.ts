import type { Env } from "../config/env.js";
import type { ClaimPlatform, ClaimProvider } from "./provider.js";
import { createTelegramProvider } from "./telegramProvider.js";
import { createTiktokProvider } from "./tiktokProvider.js";
import { createXProvider } from "./xProvider.js";

type ProviderEnv = Pick<
  Env,
  | "BACKEND_URL"
  | "X_CLIENT_ID"
  | "X_CLIENT_SECRET"
  | "TIKTOK_CLIENT_KEY"
  | "TIKTOK_CLIENT_SECRET"
  | "TELEGRAM_BOT_ID"
  | "TELEGRAM_BOT_SECRET"
>;

// The address each platform sends the person back to. Register exactly this in the platform's developer settings.
export function claimRedirectUri(backendUrl: string, platform: ClaimPlatform): string {
  return `${backendUrl.replace(/\/+$/, "")}/identities/claim/callback/${platform.toLowerCase()}`;
}

// Only platforms whose credentials are set are switched on
export function createClaimProviders(env: ProviderEnv, fetchImpl?: typeof fetch): Partial<Record<ClaimPlatform, ClaimProvider>> {
  const providers: Partial<Record<ClaimPlatform, ClaimProvider>> = {};

  if (env.X_CLIENT_ID && env.X_CLIENT_SECRET) {
    providers.X = createXProvider({
      clientId: env.X_CLIENT_ID,
      clientSecret: env.X_CLIENT_SECRET,
      redirectUri: claimRedirectUri(env.BACKEND_URL, "X"),
      fetchImpl,
    });
  }

  if (env.TIKTOK_CLIENT_KEY && env.TIKTOK_CLIENT_SECRET) {
    providers.TIKTOK = createTiktokProvider({
      clientId: env.TIKTOK_CLIENT_KEY,
      clientSecret: env.TIKTOK_CLIENT_SECRET,
      redirectUri: claimRedirectUri(env.BACKEND_URL, "TIKTOK"),
      fetchImpl,
    });
  }

  if (env.TELEGRAM_BOT_ID && env.TELEGRAM_BOT_SECRET) {
    providers.TELEGRAM = createTelegramProvider({
      clientId: env.TELEGRAM_BOT_ID,
      clientSecret: env.TELEGRAM_BOT_SECRET,
      redirectUri: claimRedirectUri(env.BACKEND_URL, "TELEGRAM"),
      fetchImpl,
    });
  }

  return providers;
}
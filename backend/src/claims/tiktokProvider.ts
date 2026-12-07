import { ClaimProviderError, callPlatform } from "./provider.js";
import type { ClaimProvider, ProviderOptions } from "./provider.js";

const AUTHORIZE_URL = "https://www.tiktok.com/v2/auth/authorize/";
const TOKEN_URL = "https://open.tiktokapis.com/v2/oauth/token/";
const USER_INFO_URL = "https://open.tiktokapis.com/v2/user/info/";

// For TikTok, `clientId` is the app's client key
export function createTiktokProvider({ clientId, clientSecret, redirectUri, fetchImpl = fetch }: ProviderOptions): ClaimProvider {
  return {
    platform: "TIKTOK",
    usesPkce: false,

    buildAuthorizationUrl(state) {
      const params = new URLSearchParams({
        client_key: clientId,
        scope: "user.info.basic,user.info.profile",
        response_type: "code",
        redirect_uri: redirectUri,
        state,
      });

      return `${AUTHORIZE_URL}?${params.toString()}`;
    },

    async completeLogin(code) {
      const token = await callPlatform(fetchImpl, TOKEN_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_key: clientId,
          client_secret: clientSecret,
          code,
          grant_type: "authorization_code",
          redirect_uri: redirectUri,
        }),
      });

      if (!token.ok || token.data.error || typeof token.data.access_token !== "string" || typeof token.data.open_id !== "string") {
        throw new ClaimProviderError(
          "EXCHANGE_FAILED",
          `TikTok token exchange: ${String(token.data.error_description ?? token.data.error ?? token.status)}`
        );
      }

      const info = await callPlatform(fetchImpl, `${USER_INFO_URL}?fields=open_id,username`, {
        headers: { Authorization: `Bearer ${token.data.access_token}` },
      });

      const failure = info.data.error as { code?: unknown; message?: unknown } | undefined;
      if (!info.ok || failure?.code !== "ok") {
        throw new ClaimProviderError("EXCHANGE_FAILED", `TikTok user info: ${String(failure?.message ?? info.status)}`);
      }

      const user = (info.data.data as { user?: { username?: unknown; open_id?: unknown } } | undefined)?.user;

      // Some TikTok accounts have no public username: they can't be matched to a handle
      if (typeof user?.username !== "string" || user.username === "") {
        throw new ClaimProviderError("NO_USERNAME", "this TikTok account has no public username");
      }

      return {
        username: user.username,
        platformUserId: typeof user.open_id === "string" ? user.open_id : token.data.open_id,
      };
    },
  };
}
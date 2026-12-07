import { ClaimProviderError, callPlatform } from "./provider.js";
import type { ClaimProvider, ProviderOptions } from "./provider.js";

const AUTHORIZE_URL = "https://twitter.com/i/oauth2/authorize";
const TOKEN_URL = "https://api.twitter.com/2/oauth2/token";
const ME_URL = "https://api.twitter.com/2/users/me";

export function createXProvider({ clientId, clientSecret, redirectUri, fetchImpl = fetch }: ProviderOptions): ClaimProvider {
  return {
    platform: "X",
    usesPkce: true,

    buildAuthorizationUrl(state, codeChallenge) {
      if (!codeChallenge) throw new Error("X login needs a PKCE code challenge");

      const params = new URLSearchParams({
        response_type: "code",
        client_id: clientId,
        redirect_uri: redirectUri,
        scope: "tweet.read users.read",
        state,
        code_challenge: codeChallenge,
        code_challenge_method: "S256",
      });

      return `${AUTHORIZE_URL}?${params.toString()}`;
    },

    async completeLogin(code, codeVerifier) {
      if (!codeVerifier) throw new Error("X login needs the PKCE code verifier");

      const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");

      const token = await callPlatform(fetchImpl, TOKEN_URL, {
        method: "POST",
        headers: { Authorization: `Basic ${basicAuth}`, "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          code,
          redirect_uri: redirectUri,
          code_verifier: codeVerifier,
        }),
      });

      if (!token.ok || typeof token.data.access_token !== "string") {
        throw new ClaimProviderError("EXCHANGE_FAILED", `X token exchange: ${String(token.data.error_description ?? token.data.error ?? token.status)}`);
      }

      const me = await callPlatform(fetchImpl, ME_URL, { headers: { Authorization: `Bearer ${token.data.access_token}` } });

      const user = me.data.data as { id?: unknown; username?: unknown } | undefined;
      if (!me.ok || typeof user?.id !== "string" || typeof user.username !== "string") {
        throw new ClaimProviderError("EXCHANGE_FAILED", `X user lookup: ${String(me.data.detail ?? me.status)}`);
      }

      return { username: user.username, platformUserId: user.id };
    },
  };
}
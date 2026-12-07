import { createPublicKey } from "node:crypto";
import type { KeyObject } from "node:crypto";
import jwt from "jsonwebtoken";
import type { JwtPayload } from "jsonwebtoken";
import { ClaimProviderError, callPlatform } from "./provider.js";
import type { ClaimProvider, ProviderOptions } from "./provider.js";

const AUTHORIZE_URL = "https://oauth.telegram.org/auth";
const TOKEN_URL = "https://oauth.telegram.org/token";
const JWKS_URL = "https://oauth.telegram.org/.well-known/jwks.json";
const ISSUER = "https://oauth.telegram.org";

// Telegram's public keys rarely change, so each provider keeps them in memory for an hour
const KEYS_TTL_MS = 60 * 60 * 1000;

interface Jwk {
  kid?: string;
  [property: string]: unknown;
}

// For Telegram, `clientId` is the bot's id and `clientSecret` is the bot's web-login secret
export function createTelegramProvider({ clientId, clientSecret, redirectUri, fetchImpl = fetch }: ProviderOptions): ClaimProvider {
  let cachedKeys: Jwk[] | null = null;
  let cachedAt = 0;

  async function loadKeys(): Promise<Jwk[]> {
    const reply = await callPlatform(fetchImpl, JWKS_URL, { headers: { Accept: "application/json" } });

    if (!reply.ok || !Array.isArray(reply.data.keys)) {
      throw new ClaimProviderError("EXCHANGE_FAILED", `Telegram signing keys: HTTP ${reply.status}`);
    }

    cachedKeys = reply.data.keys as Jwk[];
    cachedAt = Date.now();
    return cachedKeys;
  }

  async function signingKey(kid: string): Promise<KeyObject> {
    const fresh = cachedKeys !== null && Date.now() - cachedAt < KEYS_TTL_MS;
    let jwk = (fresh ? cachedKeys! : await loadKeys()).find((key) => key.kid === kid);

    // Not in our copy: Telegram may have rotated its keys, so look once more
    if (!jwk) jwk = (await loadKeys()).find((key) => key.kid === kid);
    if (!jwk) throw new ClaimProviderError("EXCHANGE_FAILED", "Telegram signing key not found");

    return createPublicKey({ key: jwk, format: "jwk" } as Parameters<typeof createPublicKey>[0]);
  }

  return {
    platform: "TELEGRAM",
    usesPkce: true,

    buildAuthorizationUrl(state, codeChallenge) {
      if (!codeChallenge) throw new Error("Telegram login needs a PKCE code challenge");

      const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: "code",
        scope: "openid profile",
        state,
        code_challenge: codeChallenge,
        code_challenge_method: "S256",
      });

      return `${AUTHORIZE_URL}?${params.toString()}`;
    },

    async completeLogin(code, codeVerifier) {
      if (!codeVerifier) throw new Error("Telegram login needs the PKCE code verifier");

      const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");

      const token = await callPlatform(fetchImpl, TOKEN_URL, {
        method: "POST",
        headers: { Authorization: `Basic ${basicAuth}`, "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          code,
          redirect_uri: redirectUri,
          client_id: clientId,
          code_verifier: codeVerifier,
        }),
      });

      if (!token.ok || typeof token.data.id_token !== "string") {
        throw new ClaimProviderError(
          "EXCHANGE_FAILED",
          `Telegram token exchange: ${String(token.data.error_description ?? token.data.error ?? token.status)}`
        );
      }
      const idToken = token.data.id_token;

      let payload: JwtPayload;
      try {
        const decoded = jwt.decode(idToken, { complete: true });
        const kid = decoded && typeof decoded !== "string" ? decoded.header.kid : undefined;
        if (!kid) throw new Error("the ID token names no signing key");

        // RS256 only: a token claiming any other algorithm is refused, whatever it says
        payload = jwt.verify(idToken, await signingKey(kid), {
          algorithms: ["RS256"],
          issuer: ISSUER,
          audience: clientId,
        }) as JwtPayload;
      } catch (error) {
        if (error instanceof ClaimProviderError) throw error;
        throw new ClaimProviderError("EXCHANGE_FAILED", `Telegram ID token: ${error instanceof Error ? error.message : "invalid"}`);
      }

      if (typeof payload.sub !== "string" || payload.sub === "") {
        throw new ClaimProviderError("EXCHANGE_FAILED", "Telegram ID token has no subject");
      }

      // A Telegram account can have no username set: it can't be matched to a handle
      const username = payload.preferred_username;
      if (typeof username !== "string" || username === "") {
        throw new ClaimProviderError("NO_USERNAME", "this Telegram account has no username");
      }

      return { username, platformUserId: payload.sub };
    },
  };
}
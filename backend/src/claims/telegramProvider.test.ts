import { generateKeyPairSync } from "node:crypto";
import type { KeyObject } from "node:crypto";
import jwt from "jsonwebtoken";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { callTo } from "../test/fakeFetch.js";
import { createTelegramProvider } from "./telegramProvider.js";

const BOT_ID = "123456";
const REDIRECT = "https://api.example.com/identities/claim/callback/telegram";
const options = { clientId: BOT_ID, clientSecret: "tg_secret", redirectUri: REDIRECT };

const TOKEN_URL = "https://oauth.telegram.org/token";
const JWKS_URL = "https://oauth.telegram.org/.well-known/jwks.json";
const ISSUER = "https://oauth.telegram.org";

const telegramKey = generateKeyPairSync("rsa", { modulusLength: 2048 });
const attackerKey = generateKeyPairSync("rsa", { modulusLength: 2048 });

const publicJwk = (key: KeyObject, kid: string) => ({ ...key.export({ format: "jwk" }), kid, alg: "RS256", use: "sig" });

function signedToken(claims: Record<string, unknown> = {}, signing: { key?: KeyObject; kid?: string } = {}, overrides: jwt.SignOptions = {}) {
  return jwt.sign({ sub: "777", preferred_username: "Ada_Lovelace", ...claims }, signing.key ?? telegramKey.privateKey, {
    algorithm: "RS256",
    keyid: signing.kid ?? "kid_1",
    issuer: ISSUER,
    audience: BOT_ID,
    expiresIn: 300,
    ...overrides,
  });
}

// A fake Telegram whose answers each test can change
function telegram() {
  const world = {
    idToken: "",
    keys: [publicJwk(telegramKey.publicKey, "kid_1")] as object[],
    tokenReply: undefined as undefined | { status: number; body: unknown },
    jwksStatus: 200,
  };

  const fetchMock = vi.fn<typeof fetch>(async (input) => {
    const url = String(input);

    if (url.startsWith(TOKEN_URL)) {
      const reply = world.tokenReply ?? { status: 200, body: { id_token: world.idToken } };
      return new Response(JSON.stringify(reply.body), { status: reply.status });
    }
    if (url.startsWith(JWKS_URL)) {
      return new Response(JSON.stringify({ keys: world.keys }), { status: world.jwksStatus });
    }
    throw new Error(`Unexpected request to ${url}`);
  });

  return { world, fetchMock, provider: createTelegramProvider({ ...options, fetchImpl: fetchMock }) };
}

describe("Telegram claim provider", () => {
  let fake: ReturnType<typeof telegram>;

  beforeEach(() => {
    fake = telegram();
    fake.world.idToken = signedToken();
  });

  it("says it uses PKCE", () => {
    expect(fake.provider.usesPkce).toBe(true);
  });

  it("builds the authorization URL", () => {
    const url = new URL(fake.provider.buildAuthorizationUrl("state_1", "challenge_1"));

    expect(url.origin + url.pathname).toBe("https://oauth.telegram.org/auth");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: BOT_ID,
      redirect_uri: REDIRECT,
      response_type: "code",
      scope: "openid profile",
      state: "state_1",
      code_challenge: "challenge_1",
      code_challenge_method: "S256",
    });
  });

  it("refuses to build a URL without a PKCE challenge", () => {
    expect(() => fake.provider.buildAuthorizationUrl("state_1")).toThrow("PKCE");
  });

  it("trades the code for a verified account, sending the bot credentials and the verifier", async () => {
    const account = await fake.provider.completeLogin("code_1", "verifier_1");

    expect(account).toEqual({ username: "Ada_Lovelace", platformUserId: "777" });

    const exchange = callTo(fake.fetchMock, TOKEN_URL);
    expect(exchange.headers.Authorization).toBe(`Basic ${Buffer.from(`${BOT_ID}:tg_secret`).toString("base64")}`);
    expect(exchange.form).toEqual({
      grant_type: "authorization_code",
      code: "code_1",
      redirect_uri: REDIRECT,
      client_id: BOT_ID,
      code_verifier: "verifier_1",
    });
  });

  it("needs the verifier to finish", async () => {
    await expect(fake.provider.completeLogin("code_1")).rejects.toThrow("verifier");
    expect(fake.fetchMock).not.toHaveBeenCalled();
  });

  describe("refuses a token that should not be trusted", () => {
    const refused = (fake: ReturnType<typeof telegram>) =>
      expect(fake.provider.completeLogin("code_1", "v")).rejects.toMatchObject({ code: "EXCHANGE_FAILED" });

    it("signed by someone other than Telegram, even when it claims Telegram's key id", async () => {
      fake.world.idToken = signedToken({}, { key: attackerKey.privateKey });
      await refused(fake);
    });

    it("issued for a different bot", async () => {
      fake.world.idToken = signedToken({}, {}, { audience: "999999" });
      await refused(fake);
    });

    it("from a different issuer", async () => {
      fake.world.idToken = signedToken({}, {}, { issuer: "https://evil.example.com" });
      await refused(fake);
    });

    it("that has expired", async () => {
      fake.world.idToken = jwt.sign({ sub: "777", preferred_username: "ada", exp: Math.floor(Date.now() / 1000) - 60 }, telegramKey.privateKey, {
        algorithm: "RS256",
        keyid: "kid_1",
        issuer: ISSUER,
        audience: BOT_ID,
      });
      await refused(fake);
    });

    it("signed with Telegram's public key used as a password (algorithm downgrade)", async () => {
      const publicPem = telegramKey.publicKey.export({ type: "spki", format: "pem" }).toString();
      fake.world.idToken = jwt.sign({ sub: "777", preferred_username: "ada" }, publicPem, {
        algorithm: "HS256",
        keyid: "kid_1",
        issuer: ISSUER,
        audience: BOT_ID,
        expiresIn: 300,
      });
      await refused(fake);
    });

    it("that is unsigned", async () => {
      fake.world.idToken = jwt.sign({ sub: "777", preferred_username: "ada" }, "", {
        algorithm: "none",
        keyid: "kid_1",
        issuer: ISSUER,
        audience: BOT_ID,
        expiresIn: 300,
      });
      await refused(fake);
    });

    it("that names no signing key, or is not a token at all", async () => {
      fake.world.idToken = jwt.sign({ sub: "777", preferred_username: "ada" }, telegramKey.privateKey, {
        algorithm: "RS256",
        issuer: ISSUER,
        audience: BOT_ID,
        expiresIn: 300,
      });
      await refused(fake);

      fake.world.idToken = "garbage";
      await refused(fake);
    });

    it("that names a key Telegram does not publish", async () => {
      fake.world.idToken = signedToken({}, { kid: "kid_unknown" });
      await refused(fake);
    });
  });

  describe("signing keys", () => {
    it("are fetched once and reused for later logins", async () => {
      await fake.provider.completeLogin("code_1", "v");
      await fake.provider.completeLogin("code_2", "v");

      const keyFetches = fake.fetchMock.mock.calls.filter(([input]) => String(input).startsWith(JWKS_URL));
      expect(keyFetches).toHaveLength(1);
    });

    it("are looked up again when Telegram rotates them", async () => {
      await fake.provider.completeLogin("code_1", "v");

      const rotated = generateKeyPairSync("rsa", { modulusLength: 2048 });
      fake.world.keys = [publicJwk(telegramKey.publicKey, "kid_1"), publicJwk(rotated.publicKey, "kid_2")];
      fake.world.idToken = signedToken({}, { key: rotated.privateKey, kid: "kid_2" });

      expect(await fake.provider.completeLogin("code_2", "v")).toEqual({ username: "Ada_Lovelace", platformUserId: "777" });
    });

    it("failing to load them fails the login cleanly", async () => {
      fake.world.jwksStatus = 503;

      await expect(fake.provider.completeLogin("code_1", "v")).rejects.toMatchObject({ code: "EXCHANGE_FAILED" });
    });
  });

  it("reports an account with no username as its own problem", async () => {
    fake.world.idToken = signedToken({ preferred_username: undefined });
    await expect(fake.provider.completeLogin("code_1", "v")).rejects.toMatchObject({ code: "NO_USERNAME" });

    fake.world.idToken = signedToken({ preferred_username: "" });
    await expect(fake.provider.completeLogin("code_1", "v")).rejects.toMatchObject({ code: "NO_USERNAME" });
  });

  it("fails cleanly when Telegram refuses the code, keeping its wording out of the message", async () => {
    fake.world.tokenReply = { status: 400, body: { error: "invalid_grant", error_description: "Code expired" } };

    const error = await fake.provider.completeLogin("bad", "v").catch((e) => e);

    expect(error).toMatchObject({ code: "EXCHANGE_FAILED" });
    expect(error.message).toBe("EXCHANGE_FAILED");
  });

  it("fails cleanly when the reply holds no ID token", async () => {
    fake.world.tokenReply = { status: 200, body: { access_token: "abc" } };

    await expect(fake.provider.completeLogin("code_1", "v")).rejects.toMatchObject({ code: "EXCHANGE_FAILED" });
  });

  it("fails cleanly when Telegram cannot be reached", async () => {
    const down = vi.fn<typeof fetch>(async () => {
      throw new TypeError("network down");
    });

    await expect(createTelegramProvider({ ...options, fetchImpl: down }).completeLogin("code_1", "v")).rejects.toMatchObject({
      code: "EXCHANGE_FAILED",
    });
  });
});
import { describe, it, expect, vi } from "vitest";
import { callTo, routedFetch } from "../test/fakeFetch.js";
import { createXProvider } from "./xProvider.js";

const REDIRECT = "https://api.example.com/identities/claim/callback/x";
const options = { clientId: "x_id", clientSecret: "x_secret", redirectUri: REDIRECT };

const TOKEN = "https://api.twitter.com/2/oauth2/token";
const ME = "https://api.twitter.com/2/users/me";

const happyRoutes = {
  [TOKEN]: { body: { access_token: "access_1" } },
  [ME]: { body: { data: { id: "42", username: "Ada_Lovelace" } } },
};

describe("X claim provider", () => {
  it("says it uses PKCE", () => {
    expect(createXProvider(options).usesPkce).toBe(true);
  });

  it("builds the authorization URL", () => {
    const url = new URL(createXProvider(options).buildAuthorizationUrl("state_1", "challenge_1"));

    expect(url.origin + url.pathname).toBe("https://twitter.com/i/oauth2/authorize");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      response_type: "code",
      client_id: "x_id",
      redirect_uri: REDIRECT,
      scope: "tweet.read users.read",
      state: "state_1",
      code_challenge: "challenge_1",
      code_challenge_method: "S256",
    });
  });

  it("refuses to build a URL without a PKCE challenge", () => {
    expect(() => createXProvider(options).buildAuthorizationUrl("state_1")).toThrow("PKCE");
  });

  it("trades the code for the account, using the client credentials and the verifier", async () => {
    const fetchMock = routedFetch(happyRoutes);

    const account = await createXProvider({ ...options, fetchImpl: fetchMock }).completeLogin("code_1", "verifier_1");

    expect(account).toEqual({ username: "Ada_Lovelace", platformUserId: "42" });

    const token = callTo(fetchMock, TOKEN);
    expect(token.headers.Authorization).toBe(`Basic ${Buffer.from("x_id:x_secret").toString("base64")}`);
    expect(token.form).toEqual({
      grant_type: "authorization_code",
      code: "code_1",
      redirect_uri: REDIRECT,
      code_verifier: "verifier_1",
    });
    expect(callTo(fetchMock, ME).headers.Authorization).toBe("Bearer access_1");
  });

  it("needs the verifier to finish", async () => {
    const fetchMock = routedFetch(happyRoutes);

    await expect(createXProvider({ ...options, fetchImpl: fetchMock }).completeLogin("code_1")).rejects.toThrow("verifier");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fails cleanly when X refuses the code, keeping X's wording out of the message", async () => {
    const fetchMock = routedFetch({ ...happyRoutes, [TOKEN]: { status: 400, body: { error: "invalid_grant", error_description: "Value passed for the authorization code was invalid." } } });

    const error = await createXProvider({ ...options, fetchImpl: fetchMock }).completeLogin("bad", "v").catch((e) => e);

    expect(error).toMatchObject({ code: "EXCHANGE_FAILED" });
    expect(error.message).toBe("EXCHANGE_FAILED");
    expect(error.detail).toContain("invalid");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("fails cleanly when the account lookup fails or is incomplete", async () => {
    for (const reply of [{ status: 401, body: { detail: "Unauthorized" } }, { body: { data: { id: "42" } } }, { body: {} }]) {
      const fetchMock = routedFetch({ ...happyRoutes, [ME]: reply });

      await expect(createXProvider({ ...options, fetchImpl: fetchMock }).completeLogin("code_1", "v")).rejects.toMatchObject({
        code: "EXCHANGE_FAILED",
      });
    }
  });

  it("fails cleanly when X cannot be reached", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => {
      throw new TypeError("network down");
    });

    await expect(createXProvider({ ...options, fetchImpl: fetchMock }).completeLogin("code_1", "v")).rejects.toMatchObject({
      code: "EXCHANGE_FAILED",
    });
  });

  it("copes with a reply that is not JSON", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response("<html>Bad gateway</html>", { status: 502 }));

    await expect(createXProvider({ ...options, fetchImpl: fetchMock }).completeLogin("code_1", "v")).rejects.toMatchObject({
      code: "EXCHANGE_FAILED",
    });
  });
});